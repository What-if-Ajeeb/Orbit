import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/shared/ui/AppText';
import { Button } from '@/shared/ui/Button';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { formatRelative } from '@/shared/utils/dates';
import {
  CATEGORY_META,
  RISK_META,
  categoryLabel,
  isReadOnlyCategory,
  type PermissionDecisionOption,
  type PermissionRequestRecord,
  type RiskLevel,
} from '@/engine/permissions/index';
import { layout, radius, spacing } from '@/shared/theme/theme';

type IconName = keyof typeof Ionicons.glyphMap;

type PermissionDialogProps = {
  request: PermissionRequestRecord;
  queued: number;
  busy: PermissionDecisionOption | null;
  error: string | null;
  onResolve: (option: PermissionDecisionOption) => void;
  onCancel: () => void;
};

const ROLE_LABELS: Record<PermissionRequestRecord['agentRole'], string> = {
  master: 'Master agent',
  specialist: 'Specialist agent',
  dynamic: 'Dynamic agent',
};

function iconOrFallback(name: string): IconName {
  return name in Ionicons.glyphMap ? (name as IconName) : 'sparkles';
}

function riskColor(risk: RiskLevel, colors: AppTheme['colors']): string {
  if (risk === 'high' || risk === 'critical') {
    return colors.danger;
  }

  if (risk === 'medium') {
    return colors.warning;
  }

  return colors.success;
}

function riskSoftColor(risk: RiskLevel, colors: AppTheme['colors']): string {
  if (risk === 'high' || risk === 'critical') {
    return colors.dangerSoft;
  }

  if (risk === 'medium') {
    return colors.warningSoft;
  }

  return colors.successSoft;
}

type Impact = {
  icon: IconName;
  label: string;
  tone: 'read' | 'change' | 'external';
};

/** What this request would do, in one line per consequence. */
function impactsFor(request: PermissionRequestRecord): Impact[] {
  const readOnly = isReadOnlyCategory(request.category);
  const impacts: Impact[] = [
    request.external
      ? { icon: 'cloud-upload-outline', label: 'Sends data to an outside service', tone: 'external' }
      : readOnly
        ? { icon: 'eye-outline', label: 'Reads information only', tone: 'read' }
        : { icon: 'create-outline', label: 'Changes data on this device', tone: 'change' },
  ];

  if (!readOnly || request.external) {
    impacts.push(
      request.reversible
        ? { icon: 'refresh-outline', label: 'Can be undone', tone: 'change' }
        : request.external
          ? { icon: 'alert-circle-outline', label: 'Outside ORBIT: may not be undoable', tone: 'external' }
          : { icon: 'alert-circle-outline', label: 'Cannot be undone', tone: 'change' }
    );
  }

  return impacts;
}

export function PermissionDialog({
  request,
  queued,
  busy,
  error,
  onResolve,
  onCancel,
}: PermissionDialogProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const progress = useState(() => new Animated.Value(0))[0];
  const [detailsOpen, setDetailsOpen] = useState(false);
  const canSave =
    request.allowAlways &&
    request.risk !== 'high' &&
    request.risk !== 'critical' &&
    !request.freshConfirmation &&
    request.metadata.policyDecision !== 'ask';
  const requiresFresh =
    request.freshConfirmation || request.risk === 'high' || request.risk === 'critical';
  const consequences =
    typeof request.metadata.consequences === 'string'
      ? request.metadata.consequences.split(' | ').filter(Boolean)
      : [];
  const disabled = busy !== null;
  const impacts = impactsFor(request);
  const risk = riskColor(request.risk, colors);
  const riskSoft = riskSoftColor(request.risk, colors);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress]);

  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [26, 0],
  });
  const scale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1],
  });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onCancel}
      accessibilityViewIsModal
    >
      <View style={styles.overlay}>
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel permission request"
          onPress={disabled ? undefined : onCancel}
          style={StyleSheet.absoluteFill}
        />

        <Animated.View
          style={[
            styles.card,
            {
              width: Math.min(width - spacing.lg * 2, 440),
              maxHeight: height - insets.top - insets.bottom - spacing.xl,
              marginTop: insets.top + spacing.md,
              marginBottom: insets.bottom + spacing.md,
              opacity: progress,
              transform: [{ translateY }, { scale }],
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons
                name={iconOrFallback(CATEGORY_META[request.category].icon)}
                size={20}
                color={colors.accent}
              />
            </View>

            <View style={styles.headerCopy}>
              <AppText style={styles.title}>{request.title}</AppText>
              <AppText style={styles.meta} numberOfLines={1}>
                {request.agentName} · {categoryLabel(request.category)}
              </AppText>
            </View>

            {queued > 1 ? (
              <View style={styles.queuePill}>
                <AppText style={styles.queueText}>1 of {queued}</AppText>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel permission request"
              disabled={disabled}
              onPress={onCancel}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView
            bounces={false}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.riskRow}>
              <View style={[styles.riskPill, { backgroundColor: riskSoft }]}>
                <View style={[styles.riskDot, { backgroundColor: risk }]} />
                <AppText style={[styles.riskText, { color: risk }]}>
                  {RISK_META[request.risk].label}
                </AppText>
              </View>
              <AppText style={styles.expiryText}>Expires {formatRelative(request.expiresAt)}</AppText>
            </View>

            <AppText style={styles.summary}>{request.summary}</AppText>

            {request.reason ? (
              <View style={styles.whyRow}>
                <Ionicons name="help-circle-outline" size={15} color={colors.textMuted} />
                <AppText style={styles.whyText}>{request.reason}</AppText>
              </View>
            ) : null}

            <View style={styles.impactList}>
              {impacts.map((impact) => (
                <View key={impact.label} style={styles.impactRow}>
                  <Ionicons
                    name={impact.icon}
                    size={15}
                    color={
                      impact.tone === 'external'
                        ? colors.warning
                        : impact.tone === 'read'
                          ? colors.textMuted
                          : colors.text
                    }
                  />
                  <AppText
                    style={[
                      styles.impactText,
                      impact.tone === 'external' && styles.impactTextExternal,
                    ]}
                  >
                    {impact.label}
                  </AppText>
                </View>
              ))}
            </View>

            <View style={styles.section}>
              <AppText style={styles.sectionTitle}>What will happen</AppText>
              {request.actions.map((action, index) => (
                <View key={`${request.id}-action-${index}`} style={styles.bulletRow}>
                  <View style={styles.bullet} />
                  <AppText style={styles.bulletText}>{action}</AppText>
                </View>
              ))}
            </View>

            {consequences.length ? (
              <View style={styles.section}>
                <AppText style={styles.sectionTitle}>If you allow it</AppText>
                {consequences.map((consequence, index) => (
                  <View key={`${request.id}-consequence-${index}`} style={styles.bulletRow}>
                    <View style={[styles.bullet, styles.bulletWarning]} />
                    <AppText style={styles.bulletText}>{consequence}</AppText>
                  </View>
                ))}
              </View>
            ) : null}

            {request.commandPreview ? (
              <View style={styles.commandBox}>
                <View style={styles.commandHeader}>
                  <Ionicons name="terminal-outline" size={13} color={colors.warning} />
                  <AppText style={styles.commandLabel}>Exact command</AppText>
                </View>
                <AppText selectable style={styles.commandText}>
                  {request.commandPreview}
                </AppText>
              </View>
            ) : null}

            {requiresFresh ? (
              <View style={styles.warningRow}>
                <Ionicons name="shield-half-outline" size={15} color={colors.danger} />
                <AppText style={styles.warningText}>
                  {request.risk === 'critical'
                    ? 'Payments, external sending, permanent deletion and security changes always need a fresh decision.'
                    : 'High-risk actions ask every time. A saved choice cannot skip this.'}
                </AppText>
              </View>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={detailsOpen ? 'Hide details' : 'Show details'}
              accessibilityState={{ expanded: detailsOpen }}
              onPress={() => setDetailsOpen((open) => !open)}
              style={({ pressed }) => [styles.detailsToggle, pressed && styles.pressed]}
            >
              <AppText style={styles.detailsToggleText}>
                {detailsOpen ? 'Hide details' : 'Details'}
              </AppText>
              <Ionicons
                name={detailsOpen ? 'chevron-up' : 'chevron-down'}
                size={16}
                color={colors.textMuted}
              />
            </Pressable>

            {detailsOpen ? (
              <View style={styles.details}>
                <DetailRow label="Agent" value={`${request.agentName} · ${ROLE_LABELS[request.agentRole]}`} />
                <DetailRow label="Tool" value={request.toolName} mono />
                <DetailRow
                  label="Target"
                  value={`${request.target.label}${request.target.detail ? ` · ${request.target.detail}` : ''}`}
                />
                <DetailRow label="Project" value={request.projectLabel} />
                <DetailRow label="Scope" value={request.scopeKey} mono />
                <DetailRow label="Resource" value={request.resourceKey} mono />
                {request.conversationId != null ? (
                  <DetailRow label="Chat" value={`Conversation ${request.conversationId}`} />
                ) : null}
                <DetailRow
                  label="Undo"
                  value={
                    request.reversible
                      ? 'ORBIT keeps a recoverable copy in Agent activity.'
                      : request.external
                        ? 'External service: ORBIT cannot guarantee this can be undone.'
                        : 'ORBIT cannot undo this action.'
                  }
                />

                <View style={styles.moreChoices}>
                  <AppText style={styles.sectionTitle}>More choices</AppText>
                  {canSave ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={disabled}
                      onPress={() => onResolve('allow_session')}
                      style={({ pressed }) => [
                        styles.choiceButton,
                        pressed && styles.pressed,
                        disabled && styles.disabled,
                      ]}
                    >
                      <AppText style={styles.choiceText}>Allow for this session</AppText>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    disabled={disabled}
                    onPress={() => onResolve('ask_every_time')}
                    style={({ pressed }) => [
                      styles.choiceButton,
                      pressed && styles.pressed,
                      disabled && styles.disabled,
                    ]}
                  >
                    <AppText style={styles.choiceText}>Keep asking every time</AppText>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={disabled}
                    onPress={() => onResolve('never_allow')}
                    style={({ pressed }) => [
                      styles.choiceButton,
                      pressed && styles.pressed,
                      disabled && styles.disabled,
                    ]}
                  >
                    <AppText style={[styles.choiceText, styles.choiceDanger]}>
                      Never allow this again
                    </AppText>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {error ? (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
                <AppText style={styles.errorText}>{error}</AppText>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <View style={styles.buttonRow}>
              <Button
                label="Deny"
                variant="secondary"
                style={styles.actionButton}
                onPress={() => onResolve('deny')}
                loading={busy === 'deny'}
                disabled={disabled}
              />
              <Button
                label="Allow once"
                style={styles.actionButton}
                onPress={() => onResolve('allow_once')}
                loading={busy === 'allow_once'}
                disabled={disabled}
              />
            </View>

            {canSave ? (
              <Pressable
                accessibilityRole="button"
                disabled={disabled}
                onPress={() => onResolve('always_allow')}
                style={({ pressed }) => [
                  styles.alwaysButton,
                  pressed && styles.pressed,
                  disabled && styles.disabled,
                ]}
              >
                <AppText style={styles.alwaysText}>
                  {busy === 'always_allow' ? 'Saving…' : 'Always allow for this exact action'}
                </AppText>
              </Pressable>
            ) : (
              <AppText style={styles.footnote}>
                Always allow is not available here. This request asks every time.
              </AppText>
            )}

            <AppText style={styles.footnote}>
              ORBIT waits for your decision and never runs this action first.
            </AppText>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function DetailRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.detailRow}>
      <AppText style={styles.detailLabel}>{label}</AppText>
      <AppText style={[styles.detailValue, mono && styles.mono]} selectable={mono}>
        {value}
      </AppText>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    overlay: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    backdrop: {
      backgroundColor: 'rgba(3, 6, 12, 0.6)',
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: 1,
      overflow: 'hidden',
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
      paddingBottom: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    headerIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm,
      height: 40,
      justifyContent: 'center',
      width: 40,
    },
    headerCopy: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    title: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
      lineHeight: 22,
    },
    meta: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 16,
    },
    queuePill: {
      backgroundColor: colors.accentSoft,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    queueText: {
      color: colors.accent,
      fontSize: 10,
      fontWeight: '700',
    },
    closeButton: {
      alignItems: 'center',
      borderRadius: radius.sm,
      height: layout.iconButton,
      justifyContent: 'center',
      width: layout.iconButton,
    },
    scrollContent: {
      gap: spacing.sm + 2,
      paddingBottom: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    riskRow: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    riskPill: {
      alignItems: 'center',
      borderRadius: radius.pill,
      flexDirection: 'row',
      gap: 5,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    riskDot: {
      borderRadius: 3,
      height: 6,
      width: 6,
    },
    riskText: {
      fontSize: 11,
      fontWeight: '700',
    },
    expiryText: {
      color: colors.textFaint,
      fontSize: 11,
    },
    summary: {
      color: colors.textMuted,
      fontSize: 14,
      lineHeight: 20,
    },
    whyRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.xs + 1,
    },
    whyText: {
      color: colors.textMuted,
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
    },
    impactList: {
      gap: 5,
    },
    impactRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs + 1,
    },
    impactText: {
      color: colors.text,
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
    },
    impactTextExternal: {
      color: colors.warning,
      fontWeight: '600',
    },
    section: {
      gap: 5,
    },
    sectionTitle: {
      color: colors.textFaint,
      fontSize: 12,
      fontWeight: '700',
      letterSpacing: 0.2,
    },
    bulletRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    bullet: {
      backgroundColor: colors.accent,
      borderRadius: 3,
      height: 5,
      marginTop: 7,
      width: 5,
    },
    bulletWarning: {
      backgroundColor: colors.warning,
    },
    bulletText: {
      color: colors.text,
      flex: 1,
      fontSize: 13,
      lineHeight: 19,
    },
    commandBox: {
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.warning,
      borderRadius: radius.sm,
      borderWidth: 1,
      gap: spacing.xs,
      padding: spacing.sm,
    },
    commandHeader: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 5,
    },
    commandLabel: {
      color: colors.warning,
      fontSize: 11,
      fontWeight: '700',
    },
    commandText: {
      color: colors.text,
      fontFamily: Platform.select({ android: 'monospace', default: 'monospace' }),
      fontSize: 12,
      lineHeight: 17,
    },
    warningRow: {
      alignItems: 'flex-start',
      backgroundColor: colors.dangerSoft,
      borderRadius: radius.sm,
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.sm,
    },
    warningText: {
      color: colors.danger,
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
    },
    detailsToggle: {
      alignItems: 'center',
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      justifyContent: 'space-between',
      minHeight: layout.touchTarget,
    },
    detailsToggleText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    details: {
      gap: spacing.sm,
      paddingBottom: spacing.xs,
    },
    detailRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    detailLabel: {
      color: colors.textFaint,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 18,
      width: 70,
    },
    detailValue: {
      color: colors.textMuted,
      flex: 1,
      fontSize: 12,
      lineHeight: 18,
    },
    mono: {
      fontFamily: Platform.select({ android: 'monospace', default: 'monospace' }),
    },
    moreChoices: {
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: 2,
      paddingTop: spacing.sm,
    },
    choiceButton: {
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      paddingHorizontal: 2,
    },
    choiceText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '500',
    },
    choiceDanger: {
      color: colors.danger,
    },
    errorRow: {
      alignItems: 'flex-start',
      backgroundColor: colors.dangerSoft,
      borderRadius: radius.sm,
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.sm,
    },
    errorText: {
      color: colors.danger,
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
    },
    actions: {
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      gap: spacing.xs + 2,
      padding: spacing.md,
      paddingTop: spacing.sm,
    },
    buttonRow: {
      flexDirection: 'row',
      gap: spacing.xs + 2,
    },
    actionButton: {
      flex: 1,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm,
    },
    alwaysButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.sm,
    },
    alwaysText: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: '600',
    },
    footnote: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 15,
      textAlign: 'center',
    },
    pressed: {
      opacity: 0.75,
    },
    disabled: {
      opacity: 0.5,
    },
  });
