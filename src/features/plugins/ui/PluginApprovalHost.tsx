import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/shared/ui/AppText';
import { Button } from '@/shared/ui/Button';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  pluginApprovalService,
  type PluginApprovalRequest,
} from '@/engine/plugins/approvals';
import {
  PLUGIN_PERMISSION_META,
  isSensitivePermission,
} from '@/engine/plugins/permissions';
import type { PluginTrustLevel } from '@/engine/plugins/types';
import { layout, radius, spacing } from '@/shared/theme/theme';

const TRUST_LABEL: Record<PluginTrustLevel, string> = {
  official: 'Official ORBIT plugin',
  verified: 'Verified publisher',
  community: 'Community plugin',
  local: 'Installed locally',
  untrusted: 'Untrusted plugin',
};

/**
 * Global approval surface for plugin permissions and sensitive plugin tools.
 * The platform blocks on this modal and defaults to deny after two minutes or
 * when the host unmounts.
 */
export function PluginApprovalHost() {
  const [request, setRequest] = useState<PluginApprovalRequest | null>(() =>
    pluginApprovalService.getPending()
  );
  const [busy, setBusy] = useState<'allow' | 'deny' | null>(null);
  const denyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (denyTimerRef.current !== null) {
      clearTimeout(denyTimerRef.current);
      denyTimerRef.current = null;
    }

    const update = () => {
      setRequest(pluginApprovalService.getPending());
      setBusy(null);
    };

    update();
    const unsubscribe = pluginApprovalService.subscribe(update);

    return () => {
      unsubscribe();
      // Defer one macrotask so a development StrictMode remount cancels the
      // teardown instead of denying a live request. A real unmount still
      // denies every blocked request on the next tick.
      denyTimerRef.current = setTimeout(() => {
        denyTimerRef.current = null;
        pluginApprovalService.denyAll();
      }, 0);
    };
  }, []);

  if (!request) {
    return null;
  }

  return (
    <PluginApprovalDialog
      key={request.id}
      request={request}
      busy={busy}
      onAllow={() => {
        setBusy('allow');
        pluginApprovalService.approve(request.id);
      }}
      onDeny={() => {
        setBusy('deny');
        pluginApprovalService.deny(request.id);
      }}
    />
  );
}

export function PluginApprovalDialog({
  request,
  busy,
  onAllow,
  onDeny,
}: {
  request: PluginApprovalRequest;
  busy: 'allow' | 'deny' | null;
  onAllow: () => void;
  onDeny: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const disabled = busy !== null;
  const install = request.kind === 'install' ? request : null;
  const channel = request.kind === 'channel' ? request : null;
  const sensitiveCount = request.permissions.filter(isSensitivePermission).length;

  const kindLabel = install
    ? install.requiresUpdate
      ? 'Plugin update'
      : 'Plugin install'
    : channel
      ? 'Plugin channel'
      : request.kind === 'tool'
        ? 'Plugin tool'
        : 'Plugin permission';

  const allowLabel = install
    ? install.requiresUpdate
      ? 'Update plugin'
      : 'Install plugin'
    : channel
      ? 'Create channel'
      : request.kind === 'tool'
        ? 'Run once'
        : 'Allow access';

  const impact = install
    ? `${install.requiresUpdate ? 'Updates' : 'Installs'} on this device and grants only the permissions listed below.`
    : channel
      ? 'Creates one local channel for this plugin’s posts.'
      : request.kind === 'tool'
        ? 'Runs this tool once with the plugin’s existing access.'
        : 'Grants this plugin the access listed below.';

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={disabled ? undefined : onDeny}
      accessibilityViewIsModal
    >
      <View style={styles.overlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Deny plugin request"
          onPress={disabled ? undefined : onDeny}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.card,
            {
              marginTop: insets.top + spacing.md,
              marginBottom: insets.bottom + spacing.md,
            },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.iconBubble}>
              <Ionicons
                name={
                  install
                    ? 'extension-puzzle-outline'
                    : channel
                      ? 'albums-outline'
                      : request.kind === 'tool'
                        ? 'flash-outline'
                        : 'shield-checkmark-outline'
                }
                size={21}
                color={colors.accent}
              />
            </View>
            <View style={styles.headerText}>
              <AppText style={styles.kindLabel}>{kindLabel}</AppText>
              <AppText style={styles.title}>{request.pluginName}</AppText>
              <AppText style={styles.subtitle}>{TRUST_LABEL[request.trustLevel]}</AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Deny and close"
              disabled={disabled}
              onPress={onDeny}
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.pressed,
                disabled && styles.disabled,
              ]}
            >
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            <AppText style={styles.reason}>{request.reason}</AppText>

            <View style={styles.impactRow}>
              <Ionicons
                name={install ? 'download-outline' : channel ? 'add-circle-outline' : 'flash-outline'}
                size={15}
                color={colors.textMuted}
              />
              <AppText style={styles.impactText}>{impact}</AppText>
            </View>

            {request.permissions.length > 0 ? (
              <View style={styles.permissionList}>
                <AppText style={styles.sectionTitle}>Access requested</AppText>
                {request.permissions.map((permission) => {
                  const meta = PLUGIN_PERMISSION_META[permission];
                  const sensitive = isSensitivePermission(permission);

                  return (
                    <View key={permission} style={styles.permissionRow}>
                      <Ionicons
                        name={sensitive ? 'warning-outline' : 'checkmark-circle-outline'}
                        size={16}
                        color={sensitive ? colors.warning : colors.accent}
                      />
                      <View style={styles.permissionText}>
                        <AppText style={styles.permissionLabel}>
                          {meta?.label ?? permission}
                        </AppText>
                        {meta?.description ? (
                          <AppText style={styles.permissionDetail}>{meta.description}</AppText>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {sensitiveCount > 0 ? (
              <View style={styles.warningRow}>
                <Ionicons name="alert-circle-outline" size={15} color={colors.warning} />
                <AppText style={styles.warningText}>
                  Sensitive access is granted only if you allow it now.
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
                {install ? (
                  <>
                    <DetailRow label="Needed for" value={install.capabilityLabel} />
                    <DetailRow
                      label="Version"
                      value={`${install.pluginVersion}${install.requiresUpdate ? ' (update)' : ''}`}
                    />
                    <DetailRow
                      label="Publisher"
                      value={`${install.inspection?.publisherName ?? 'Unknown'} (${
                        install.inspection?.publisherVerified ? 'verified' : 'not verified'
                      })`}
                    />
                    <DetailRow
                      label="Checks"
                      value={`${install.inspection?.registry ?? 'bundled catalog'} · compatibility ${
                        install.inspection?.compatible === false ? 'failed' : 'checked'
                      }${
                        install.inspection?.minimumOrbitVersion
                          ? ` · needs ORBIT ${install.inspection.minimumOrbitVersion}+`
                          : ''
                      }`}
                    />
                    {install.inspection?.warnings.length ? (
                      <View style={styles.detailList}>
                        <AppText style={styles.detailLabel}>Review notes</AppText>
                        {install.inspection.warnings.map((warning, index) => (
                          <AppText key={`${warning}-${index}`} style={styles.detailItem}>
                            · {warning}
                          </AppText>
                        ))}
                      </View>
                    ) : null}
                    <View style={styles.detailList}>
                      <AppText style={styles.detailLabel}>What will happen</AppText>
                      {install.steps.map((step, index) => (
                        <AppText key={`${step}-${index}`} style={styles.detailItem}>
                          · {step}
                        </AppText>
                      ))}
                    </View>
                    {install.dependencies.length > 0 ? (
                      <View style={styles.detailList}>
                        <AppText style={styles.detailLabel}>Dependencies</AppText>
                        {install.dependencies.map((dependency) => (
                          <AppText key={dependency.pluginId} style={styles.detailItem}>
                            · {dependency.name} {dependency.version} (
                            {dependency.installed ? 'installed' : 'will install'},{' '}
                            {dependency.running ? 'active' : 'will activate'})
                          </AppText>
                        ))}
                      </View>
                    ) : null}
                    {install.requiresSandbox ? (
                      <AppText style={styles.detailNote}>
                        Requests mediated sandbox access. Rust checks every operation and
                        sensitive operations still need fresh approval.
                      </AppText>
                    ) : null}
                  </>
                ) : null}

                {channel ? (
                  <AppText style={styles.detailNote}>
                    “{channel.channelName}” will be created for this plugin’s posts. Posts appear
                    as assistant messages there, and the channel grants no tools or permissions.
                  </AppText>
                ) : null}

                {install?.task?.trim() ? (
                  <DetailRow label="Task" value={install.task.trim()} />
                ) : null}
                <DetailRow
                  label="Request"
                  value={`#${request.id}${
                    install?.conversationId != null ? ` · conversation ${install.conversationId}` : ''
                  }`}
                  mono
                />
                <AppText style={styles.detailNote}>
                  {install
                    ? 'Approving affects only this reviewed plugin. Nothing is downloaded or installed for other plugins.'
                    : channel
                      ? 'Approving creates one local channel. It does not grant agent tool permissions or access to other plugins’ data.'
                      : "Approving grants only the listed permissions to this plugin. It never grants agent tool permissions or access to other plugins' data."}
                </AppText>
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <Button
              label={allowLabel}
              onPress={onAllow}
              loading={busy === 'allow'}
              disabled={disabled}
              style={styles.action}
            />
            <Button
              label="Deny"
              variant="secondary"
              onPress={onDeny}
              loading={busy === 'deny'}
              disabled={disabled}
              style={styles.action}
            />
          </View>
        </View>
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
      backgroundColor: 'rgba(3, 6, 12, 0.6)',
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: radius.lg,
      borderWidth: 1,
      maxHeight: '86%',
      maxWidth: 440,
      overflow: 'hidden',
      width: '100%',
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.md,
    },
    iconBubble: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: radius.sm,
      height: 42,
      justifyContent: 'center',
      width: 42,
    },
    headerText: {
      flex: 1,
      gap: 1,
      minWidth: 0,
    },
    kindLabel: {
      color: colors.accent,
      fontSize: 11,
      fontWeight: '700',
    },
    title: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
      lineHeight: 23,
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 16,
    },
    closeButton: {
      alignItems: 'center',
      height: layout.iconButton,
      justifyContent: 'center',
      width: layout.iconButton,
    },
    content: {
      gap: spacing.sm + 2,
      paddingBottom: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    reason: {
      color: colors.text,
      fontSize: 14,
      lineHeight: 20,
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
    permissionList: {
      gap: spacing.sm,
    },
    sectionTitle: {
      color: colors.textFaint,
      fontSize: 12,
      fontWeight: '700',
    },
    permissionRow: {
      alignItems: 'flex-start',
      flexDirection: 'row',
      gap: spacing.sm,
    },
    permissionText: {
      flex: 1,
      gap: 1,
    },
    permissionLabel: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    permissionDetail: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    warningRow: {
      alignItems: 'flex-start',
      backgroundColor: colors.warningSoft,
      borderRadius: radius.sm,
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.sm,
    },
    warningText: {
      color: colors.warning,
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
      width: 78,
    },
    detailValue: {
      color: colors.textMuted,
      flex: 1,
      fontSize: 12,
      lineHeight: 18,
    },
    detailList: {
      gap: 2,
    },
    detailItem: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    detailNote: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 16,
    },
    mono: {
      fontFamily: 'monospace',
    },
    actions: {
      borderTopColor: colors.border,
      borderTopWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      gap: spacing.sm,
      padding: spacing.md,
    },
    action: {
      flex: 1,
      minHeight: layout.touchTarget,
    },
    pressed: {
      opacity: 0.75,
    },
    disabled: {
      opacity: 0.5,
    },
  });
