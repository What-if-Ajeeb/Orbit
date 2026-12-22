import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { FormError } from '@/shared/ui/FormError';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SidebarButton } from '@/features/navigation';
import { StatusPill, type StatusTone } from '@/shared/ui/StatusPill';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  CATEGORY_META,
  RISK_META,
  isReadOnlyCategory,
  permissionManager,
  type PermissionDecisionOption,
  type PermissionRequestRecord,
} from '@/engine/permissions/index';
import { pluginApprovalService, type PluginApprovalRequest } from '@/engine/plugins/approvals';
import { PLUGIN_PERMISSION_META } from '@/engine/plugins/permissions';
import { radius, spacing, typography } from '@/shared/theme/theme';

const subscribePermissions = (listener: () => void) => permissionManager.subscribe(listener);
const getPermissionSnapshot = () => permissionManager.getState();
const subscribePlugins = (listener: () => void) => pluginApprovalService.subscribe(listener);
const getPluginApproval = () => pluginApprovalService.getPending();
const getPluginQueued = () => pluginApprovalService.getQueuedCount();

function timeLeft(expiresAt: number): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));

  return seconds > 0 ? `${seconds}s left` : 'Expired';
}

function canSaveChoice(request: PermissionRequestRecord): boolean {
  return (
    request.allowAlways &&
    request.risk !== 'high' &&
    request.risk !== 'critical' &&
    !request.freshConfirmation &&
    request.metadata.policyDecision !== 'ask'
  );
}

function consequencesFor(request: PermissionRequestRecord): string[] {
  const value = request.metadata.consequences;
  return typeof value === 'string' ? value.split(' | ').filter(Boolean) : [];
}

function riskTone(risk: PermissionRequestRecord['risk']): StatusTone {
  return RISK_META[risk].colorToken;
}

function Detail({
  label,
  value,
  mono = false,
  warning = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  warning?: boolean;
}) {
  const styles = useStyles(makeStyles);

  return (
    <View style={styles.detailRow}>
      <AppText style={styles.detailLabel}>{label}</AppText>
      <AppText
        style={[
          styles.detailValue,
          mono && styles.monoValue,
          warning && styles.warningText,
        ]}
      >
        {value}
      </AppText>
    </View>
  );
}

export default function ApprovalsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const state = useSyncExternalStore(
    subscribePermissions,
    getPermissionSnapshot,
    getPermissionSnapshot
  );
  const pluginRequest = useSyncExternalStore(
    subscribePlugins,
    getPluginApproval,
    getPluginApproval
  );
  const pluginQueued = useSyncExternalStore(
    subscribePlugins,
    getPluginQueued,
    getPluginQueued
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyOption, setBusyOption] = useState<PermissionDecisionOption | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [moreId, setMoreId] = useState<string | null>(null);
  const [pluginDetailsOpen, setPluginDetailsOpen] = useState(false);
  const pluginInstall = pluginRequest?.kind === 'install' ? pluginRequest : null;

  const pending: PermissionRequestRecord[] = user
    ? state.queue.filter((request) => request.userId === user.id)
    : [];

  const resolve = useCallback(
    async (request: PermissionRequestRecord, option: PermissionDecisionOption) => {
      setBusyId(request.id);
      setBusyOption(option);
      setError(null);

      try {
        const result = await permissionManager.resolveRequest(request.id, option, request.userId);

        if (!result.ok) {
          setError(result.message ?? 'This request could not be resolved.');
        }
      } catch (resolveError) {
        setError(resolveError instanceof Error ? resolveError.message : 'Could not resolve request.');
      } finally {
        setBusyId(null);
        setBusyOption(null);
      }
    },
    []
  );

  const cancel = useCallback(async (request: PermissionRequestRecord) => {
    setBusyId(request.id);
    setBusyOption(null);
    setError(null);

    try {
      const result = await permissionManager.cancelRequest(request.id, request.userId);

      if (!result.ok) {
        setError(result.message ?? 'This request could not be cancelled.');
      }
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'Could not cancel request.');
    } finally {
      setBusyId(null);
    }
  }, []);

  if (!user) {
    return null;
  }

  function pluginDecision(request: PluginApprovalRequest, approved: boolean) {
    setBusyId(String(request.id));
    setBusyOption(null);

    try {
      if (approved) {
        pluginApprovalService.approve(request.id);
      } else {
        pluginApprovalService.deny(request.id);
      }
    } finally {
      setBusyId(null);
    }
  }

  const hasAny = pending.length > 0 || Boolean(pluginRequest);

  return (
    <View style={styles.root}>
      <GlassBackdrop />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          eyebrow="CONSENT QUEUE"
          title="Tool approvals"
          subtitle="Sensitive calls wait here. Denying or ignoring a request never grants access."
          left={<SidebarButton onPress={openSidebar} />}
        />

        <FormError message={error} onDismiss={() => setError(null)} />

        {!hasAny ? (
          <EmptyState
            icon="checkmark-done-outline"
            title="Nothing waiting"
            message="When an agent or plugin asks for a sensitive action, it appears here and in a dialog."
          />
        ) : (
          <View style={styles.list}>
            {pending.map((request) => {
              const consequences = consequencesFor(request);
              const busy = busyId === request.id;
              const expiry = timeLeft(request.expiresAt);
              const expanded = detailsId === request.id;
              const moreOpen = moreId === request.id;
              const savable = canSaveChoice(request);
              const fresh =
                request.freshConfirmation ||
                request.risk === 'high' ||
                request.risk === 'critical';
              const impact = request.external
                ? 'Sends data outside this device'
                : isReadOnlyCategory(request.category)
                  ? 'Reads information only'
                  : 'Changes data on this device';

              return (
                <GlassView key={request.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={styles.iconWrap}>
                      <Ionicons
                        name={request.external ? 'cloud-upload-outline' : 'shield-outline'}
                        size={20}
                        color={request.external ? colors.warning : colors.accent}
                      />
                    </View>
                    <View style={styles.cardCopy}>
                      <AppText style={styles.cardTitle}>{request.title}</AppText>
                      <AppText style={styles.meta}>
                        {request.agentName} · {CATEGORY_META[request.category].shortLabel} · {expiry}
                      </AppText>
                    </View>
                    <StatusPill
                      label={RISK_META[request.risk].shortLabel}
                      tone={riskTone(request.risk)}
                      icon="shield-outline"
                    />
                  </View>

                  <AppText style={styles.summary}>{request.summary}</AppText>

                  <View style={styles.impactRow}>
                    <Ionicons
                      name={
                        request.external
                          ? 'cloud-upload-outline'
                          : isReadOnlyCategory(request.category)
                            ? 'eye-outline'
                            : 'create-outline'
                      }
                      size={15}
                      color={request.external ? colors.warning : colors.textMuted}
                    />
                    <AppText
                      style={[styles.impactText, request.external && styles.impactExternal]}
                    >
                      {impact} ·{' '}
                      {request.reversible
                        ? 'Can be undone'
                        : request.external
                          ? 'May not be undoable'
                          : 'Cannot be undone'}
                    </AppText>
                  </View>

                  {fresh ? (
                    <View style={styles.noteBlock}>
                      <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
                      <AppText style={styles.dangerText}>
                        {request.risk === 'critical'
                          ? 'Payments, external sending, permanent deletion and security changes always need a fresh decision.'
                          : 'High-risk actions ask every time. Always allow is not offered.'}
                      </AppText>
                    </View>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    onPress={() => setDetailsId(expanded ? null : request.id)}
                    style={({ pressed }) => [styles.detailsToggle, pressed && styles.pressed]}
                  >
                    <AppText style={styles.detailsToggleText}>
                      {expanded ? 'Hide details' : 'Details'}
                    </AppText>
                    <Ionicons
                      name={expanded ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={colors.textMuted}
                    />
                  </Pressable>

                  {expanded ? (
                    <View style={styles.details}>
                      <Detail
                        label="Agent"
                        value={`${request.agentName} · ${request.agentRole}`}
                      />
                      <Detail label="Tool" value={request.toolName} mono />
                      <Detail label="Reason" value={request.reason} />
                      <View style={styles.detailRow}>
                        <AppText style={styles.detailLabel}>Action</AppText>
                        <View style={styles.detailValue}>
                          {request.actions.map((action, index) => (
                            <AppText key={`${action}-${index}`} style={styles.actionItem}>
                              · {action}
                            </AppText>
                          ))}
                        </View>
                      </View>
                      {request.target.label ? (
                        <Detail label="Target" value={request.target.label} />
                      ) : null}
                      {request.target.detail ? (
                        <Detail label="Target detail" value={request.target.detail} />
                      ) : null}
                      {request.commandPreview ? (
                        <Detail label="Command" value={request.commandPreview} mono />
                      ) : null}
                      <Detail label="Scope" value={request.scopeKey} mono />
                      <Detail label="Resource" value={request.resourceKey} mono />
                      {consequences.map((consequence, index) => (
                        <Detail
                          key={`${consequence}-${index}`}
                          label={index === 0 ? 'Consequences' : ''}
                          value={consequence}
                          warning
                        />
                      ))}
                      <AppText style={styles.detailFootnote}>
                        {request.reversible
                          ? 'Reversible from Agent activity.'
                          : request.external
                            ? 'External service: ORBIT cannot guarantee this can be undone.'
                            : 'ORBIT cannot undo this action.'}
                      </AppText>
                    </View>
                  ) : null}

                  <View style={styles.buttons}>
                    <Button
                      label="Deny"
                      variant="secondary"
                      style={styles.actionButton}
                      onPress={() => void resolve(request, 'deny')}
                      disabled={busy}
                      loading={busy && busyOption === 'deny'}
                    />
                    <Button
                      label="Allow once"
                      style={styles.actionButton}
                      onPress={() => void resolve(request, 'allow_once')}
                      disabled={busy}
                      loading={busy && busyOption === 'allow_once'}
                    />
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: moreOpen }}
                    onPress={() => setMoreId(moreOpen ? null : request.id)}
                    style={({ pressed }) => [styles.moreToggle, pressed && styles.pressed]}
                  >
                    <AppText style={styles.moreToggleText}>
                      {moreOpen ? 'Fewer options' : 'More options'}
                    </AppText>
                  </Pressable>

                  {moreOpen ? (
                    <View style={styles.moreChoices}>
                      <Button
                        label="Allow for this session"
                        variant="secondary"
                        onPress={() => void resolve(request, 'allow_session')}
                        disabled={busy || !savable}
                        loading={busy && busyOption === 'allow_session'}
                      />
                      <Button
                        label="Always allow"
                        variant="secondary"
                        onPress={() => void resolve(request, 'always_allow')}
                        disabled={busy || !savable}
                        loading={busy && busyOption === 'always_allow'}
                      />
                      {!savable ? (
                        <AppText style={styles.moreFootnote}>
                          Saved choices are not available for this request.
                        </AppText>
                      ) : null}
                      <Button
                        label="Keep asking every time"
                        variant="secondary"
                        onPress={() => void resolve(request, 'ask_every_time')}
                        disabled={busy}
                        loading={busy && busyOption === 'ask_every_time'}
                      />
                      <Button
                        label="Never allow this again"
                        variant="danger"
                        onPress={() => void resolve(request, 'never_allow')}
                        disabled={busy}
                        loading={busy && busyOption === 'never_allow'}
                      />
                    </View>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void cancel(request)}
                    style={styles.cancelLink}
                  >
                    <AppText style={styles.cancelText}>Cancel request</AppText>
                  </Pressable>
                </GlassView>
              );
            })}

            {pluginRequest ? (
              <GlassView style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={styles.iconWrap}>
                    <Ionicons name="extension-puzzle-outline" size={21} color={colors.warning} />
                  </View>
                  <View style={styles.cardCopy}>
                    <AppText style={styles.cardTitle}>{pluginRequest.pluginName}</AppText>
                    <AppText style={styles.meta}>
                      {pluginInstall
                        ? `${pluginInstall.requiresUpdate ? 'Update' : 'Install'} approval · v${pluginInstall.pluginVersion}`
                        : pluginRequest.kind === 'tool'
                          ? pluginRequest.toolName
                          : 'Permission request'}
                    </AppText>
                  </View>
                  <StatusPill
                    label={timeLeft(pluginRequest.expiresAt)}
                    tone={timeLeft(pluginRequest.expiresAt) === 'Expired' ? 'danger' : 'warning'}
                    icon="time-outline"
                  />
                </View>

                <View style={styles.pillRow}>
                  <StatusPill label="Plugin approval" tone="accent" icon="extension-puzzle-outline" />
                  {pluginInstall?.sensitivePermissions.length ? (
                    <StatusPill label="Sensitive access" tone="warning" icon="shield-outline" />
                  ) : null}
                  {pluginQueued > 0 ? (
                    <StatusPill
                      label={`${pluginQueued} more queued`}
                      tone="neutral"
                      icon="list-outline"
                    />
                  ) : null}
                </View>

                <AppText style={styles.summary}>{pluginRequest.reason}</AppText>

                {pluginInstall ? (
                  <View style={styles.details}>
                    <Detail label="Needed for" value={pluginInstall.capabilityLabel} />
                  </View>
                ) : null}

                <View style={styles.details}>
                  <View style={styles.detailRow}>
                    <AppText style={styles.detailLabel}>Permissions</AppText>
                    <View style={styles.detailValue}>
                      {pluginRequest.permissions.map((permission) => (
                        <AppText key={permission} style={styles.actionItem}>
                          · {PLUGIN_PERMISSION_META[permission]?.label ?? permission}
                        </AppText>
                      ))}
                    </View>
                  </View>
                </View>

                {pluginInstall?.sensitivePermissions.length ? (
                  <View style={styles.noteBlock}>
                    <Ionicons name="alert-circle-outline" size={15} color={colors.warning} />
                    <AppText style={styles.warningText}>
                      Sensitive access is granted only if you approve.
                    </AppText>
                  </View>
                ) : null}

                {pluginInstall ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: pluginDetailsOpen }}
                      onPress={() => setPluginDetailsOpen((open) => !open)}
                      style={({ pressed }) => [styles.detailsToggle, pressed && styles.pressed]}
                    >
                      <AppText style={styles.detailsToggleText}>
                        {pluginDetailsOpen ? 'Hide details' : 'Details'}
                      </AppText>
                      <Ionicons
                        name={pluginDetailsOpen ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color={colors.textMuted}
                      />
                    </Pressable>

                    {pluginDetailsOpen ? (
                      <View style={styles.details}>
                        <View style={styles.detailRow}>
                          <AppText style={styles.detailLabel}>Steps</AppText>
                          <View style={styles.detailValue}>
                            {pluginInstall.steps.map((step, index) => (
                              <AppText key={`${step}-${index}`} style={styles.actionItem}>
                                · {step}
                              </AppText>
                            ))}
                          </View>
                        </View>
                        {pluginInstall.dependencies.length > 0 ? (
                          <Detail
                            label="Dependencies"
                            value={pluginInstall.dependencies
                              .map((dependency) => `${dependency.name} ${dependency.version}`)
                              .join(', ')}
                          />
                        ) : null}
                      </View>
                    ) : null}
                  </>
                ) : null}

                <View style={styles.buttons}>
                  <Button
                    label="Deny"
                    variant="secondary"
                    style={styles.actionButton}
                    onPress={() => pluginDecision(pluginRequest, false)}
                    disabled={busyId === String(pluginRequest.id)}
                  />
                  <Button
                    label={
                      pluginInstall
                        ? pluginInstall.requiresUpdate
                          ? 'Update plugin'
                          : 'Install plugin'
                        : 'Allow'
                    }
                    style={styles.actionButton}
                    onPress={() => pluginDecision(pluginRequest, true)}
                    disabled={busyId === String(pluginRequest.id)}
                  />
                </View>
              </GlassView>
            ) : null}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/tool-permissions' as Href)}
          style={styles.link}
        >
          <AppText style={styles.linkText}>Review saved permissions</AppText>
          <Ionicons name="chevron-forward" size={16} color={colors.accent} />
        </Pressable>
      </ScrollView>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
    },
    list: {
      gap: spacing.md,
    },
    card: {
      padding: spacing.md,
      gap: spacing.sm,
    },
    cardHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm + 2,
    },
    iconWrap: {
      width: 42,
      height: 42,
      borderRadius: radius.md,
      backgroundColor: colors.warningSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardCopy: {
      flex: 1,
      gap: 3,
    },
    cardTitle: {
      color: colors.text,
      ...typography.body,
      fontWeight: '700',
    },
    meta: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 16,
    },
    pillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: spacing.xs,
    },
    summary: {
      color: colors.textMuted,
      ...typography.bodySmall,
      lineHeight: 19,
    },
    impactRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.xs + 1,
    },
    impactText: {
      color: colors.textMuted,
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
    },
    impactExternal: {
      color: colors.warning,
      fontWeight: '600',
    },
    detailsToggle: {
      alignItems: 'center',
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      justifyContent: 'space-between',
      minHeight: 44,
    },
    detailsToggleText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    detailFootnote: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 16,
      paddingTop: 2,
    },
    details: {
      gap: 6,
      paddingVertical: spacing.xs,
    },
    detailRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    detailLabel: {
      width: 94,
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 17,
      fontWeight: '600',
    },
    detailValue: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    monoValue: {
      color: colors.text,
      ...typography.code,
    },
    actionItem: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    warningText: {
      color: colors.warning,
      fontSize: 11,
      lineHeight: 16,
    },
    dangerText: {
      flex: 1,
      color: colors.danger,
      fontSize: 11,
      lineHeight: 16,
    },
    noteBlock: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      paddingVertical: 2,
    },
    noteText: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 16,
    },
    buttons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    actionButton: {
      flex: 1,
    },
    moreToggle: {
      alignItems: 'flex-start',
      justifyContent: 'center',
      minHeight: 44,
    },
    moreToggleText: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: '600',
    },
    moreChoices: {
      gap: spacing.sm,
    },
    moreFootnote: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 16,
    },
    pressed: {
      opacity: 0.72,
    },
    cancelLink: {
      alignSelf: 'flex-start',
      paddingVertical: spacing.xs,
    },
    cancelText: {
      color: colors.textMuted,
      fontSize: 12,
      textDecorationLine: 'underline',
    },
    link: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: spacing.xs,
      paddingVertical: spacing.sm,
    },
    linkText: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: '700',
    },
  });
