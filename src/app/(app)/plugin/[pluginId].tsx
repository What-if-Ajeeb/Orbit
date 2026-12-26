import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { PluginSettingsForm , usePluginPlatform, usePluginSnapshot } from '@/features/plugins';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { appTopBarHeight, RootTopBar } from '@/features/navigation';
import { useChannels } from '@/features/channels';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { DIAGNOSTICS_PLUGIN_ID } from '@/engine/plugins/builtins';
import { PLUGIN_PERMISSION_META } from '@/engine/plugins/permissions';
import type { PluginNavigationContribution } from '@/engine/plugins/platform';
import { radius, spacing } from '@/shared/theme/theme';

export default function PluginHomeScreen() {
  const params = useLocalSearchParams<{ pluginId?: string; screen?: string }>();
  const pluginId = params.pluginId ? decodeURIComponent(params.pluginId) : '';
  const screenId = params.screen ? decodeURIComponent(params.screen) : undefined;
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const snapshot = usePluginSnapshot();
  const platform = usePluginPlatform();

  const summary = snapshot.summaries.find(
    (candidate) => candidate.manifest.pluginId === pluginId
  );

  if (!summary || !platform) {
    return (
      <View style={styles.root}>
        <GlassBackdrop />
        <RootTopBar floating />
        <View style={[styles.content, { paddingTop: appTopBarHeight(insets.top) + spacing.md }]}>
          <ScreenHeader title="Plugin unavailable" subtitle={pluginId} />
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/plugins' as Href)}
            style={styles.backLink}
          >
            <Ionicons name="chevron-back" size={16} color={colors.accent} />
            <AppText style={styles.backLinkText}>Back to plugins</AppText>
          </Pressable>
        </View>
      </View>
    );
  }

  const manifest = summary.manifest;
  const route = screenId
    ? manifest.routes.find((candidate) => candidate.id === screenId)
    : manifest.routes[0];
  const missingScreen = Boolean(screenId && !route);
  const navEntry: PluginNavigationContribution | undefined =
    snapshot.navigation.find((entry) => entry.pluginId === pluginId);

  function emitAction(actionId: string, event: string) {
    platform?.events.emit(
      'plugin.action',
      { pluginId, actionId, event },
      'plugin-ui'
    );
  }

  const interactiveActions =
    manifest.entryPoint.kind === 'builtin' &&
    manifest.events.listens.includes('plugin.action')
      ? [
          ...manifest.toolbarActions,
          ...manifest.contextActions.filter(
            (action) => action.context === 'plugin-home'
          ),
        ]
      : [];

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.root}>
      <GlassBackdrop />
      <RootTopBar floating />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: appTopBarHeight(insets.top) + spacing.md,
            paddingBottom: insets.bottom + spacing.xl,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title={missingScreen ? 'Screen not found' : route?.title ?? manifest.name}
          subtitle={navEntry?.label ?? manifest.description}
        />

        <Pressable
          accessibilityRole="button"
          onPress={() => router.navigate('/plugins' as Href)}
          style={styles.backLink}
        >
          <Ionicons name="chevron-back" size={16} color={colors.accent} />
          <AppText style={styles.backLinkText}>All plugins</AppText>
        </Pressable>

        {summary.status !== 'running' ? (
          <GlassView style={styles.card}>
            <View style={styles.disabledRow}>
              <Ionicons name="pause-circle-outline" size={22} color={colors.warning} />
              <View style={styles.disabledText}>
                <AppText style={styles.cardTitle}>This plugin is not running</AppText>
                <AppText style={styles.muted}>
                  Enable it in the Plugin Manager to use its contributions. Nothing
                  from a disabled plugin is rendered.
                </AppText>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.navigate(
                  `/plugins/${encodeURIComponent(pluginId)}` as Href
                )
              }
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <AppText style={styles.primaryButtonText}>Manage plugin</AppText>
            </Pressable>
          </GlassView>
        ) : null}

        {summary.status === 'running' && pluginId === DIAGNOSTICS_PLUGIN_ID ? (
          <DiagnosticsPanel />
        ) : null}

        {summary.status === 'running' && pluginId !== DIAGNOSTICS_PLUGIN_ID ? (
          <GlassView style={styles.card}>
            <View style={styles.cardHeading}>
              <View style={styles.cardIcon}>
                <Ionicons
                  name={missingScreen ? 'alert-circle-outline' : 'layers-outline'}
                  size={20}
                  color={missingScreen ? colors.warning : colors.accent}
                />
              </View>
              <View style={styles.cardHeadingText}>
                <AppText style={styles.cardTitle}>
                  {missingScreen
                    ? 'Unknown screen'
                    : route?.title ?? manifest.name}
                </AppText>
                <AppText style={styles.muted}>
                  {missingScreen
                    ? `This plugin does not declare a screen named “${screenId}”.`
                    : route
                      ? `Screen “${route.id}” is rendered by ORBIT from this plugin's manifest.`
                      : 'This plugin does not declare a manifest screen; its general details are shown below.'}
                </AppText>
              </View>
            </View>

            <AppText style={styles.body}>
              {manifest.description}
            </AppText>

            {missingScreen && manifest.routes.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  router.navigate(
                    `/plugin/${encodeURIComponent(pluginId)}` as Href
                  )
                }
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Ionicons name="home-outline" size={15} color={colors.accent} />
                <AppText style={styles.secondaryButtonText}>Open plugin home</AppText>
              </Pressable>
            ) : null}

            {!missingScreen && interactiveActions.length > 0 ? (
              <View style={styles.actionRow}>
                {interactiveActions.map((action) => (
                  <Pressable
                    key={action.id}
                    accessibilityRole="button"
                    onPress={() => emitAction(action.id, action.event)}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons
                      name={
                        action.icon in Ionicons.glyphMap
                          ? (action.icon as keyof typeof Ionicons.glyphMap)
                          : 'flash-outline'
                      }
                      size={15}
                      color={colors.accent}
                    />
                    <AppText style={styles.secondaryButtonText}>{action.label}</AppText>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </GlassView>
        ) : null}

        {summary.status !== 'available' ? (
          <PluginChannelCard pluginId={pluginId} pluginName={manifest.name} />
        ) : null}

        {manifest.dashboardWidgets.length > 0 && summary.status === 'running' ? (
          <View style={styles.widgetGrid}>
            {manifest.dashboardWidgets.map((widget) => (
              <GlassView key={widget.id} style={styles.widget}>
                <AppText style={styles.widgetTitle}>{widget.title}</AppText>
                <AppText style={styles.widgetBody}>{widget.description}</AppText>
                <AppText style={styles.widgetMeta}>
                  {manifest.name} · {widget.size ?? 'small'}
                </AppText>
              </GlassView>
            ))}
          </View>
        ) : null}

        <GlassView style={styles.card}>
          <AppText style={styles.cardTitle}>Plugin settings</AppText>
          <PluginSettingsForm
            key={pluginId}
            platform={platform}
            pluginId={pluginId}
            fields={manifest.settingsSchema}
          />
        </GlassView>

        <GlassView style={styles.card}>
          <AppText style={styles.cardTitle}>Declared permissions</AppText>
          {manifest.permissions.length === 0 ? (
            <AppText style={styles.muted}>No permissions requested.</AppText>
          ) : (
            <View style={styles.permissionList}>
              {manifest.permissions.map((permission) => {
                const granted = platform.permissions.has(pluginId, permission);

                return (
                  <View key={permission} style={styles.permissionRow}>
                    <Ionicons
                      name={granted ? 'checkmark-circle' : 'close-circle'}
                      size={14}
                      color={granted ? colors.success : colors.textFaint}
                    />
                    <AppText style={styles.permissionText}>
                      {PLUGIN_PERMISSION_META[permission].label}
                    </AppText>
                  </View>
                );
              })}
            </View>
          )}
        </GlassView>

        <View style={styles.footerRow}>
          <AppText style={styles.footerText}>
            v{manifest.version} · {summary.trustLevel}
          </AppText>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.navigate(
                `/plugins/${encodeURIComponent(pluginId)}` as Href
              )
            }
            style={({ pressed }) => [styles.footerLink, pressed && styles.pressed]}
          >
            <Ionicons name="settings-outline" size={14} color={colors.accent} />
            <AppText style={styles.footerLinkText}>Plugin details</AppText>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/**
 * Post-install channel affordance: an installed plugin can be given its own
 * channel from here, or jump straight into the channel already bound to it.
 * Creating it is an explicit tap — installs never create channels silently.
 */
function PluginChannelCard({
  pluginId,
  pluginName,
}: {
  pluginId: string;
  pluginName: string;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const { channels, createChannelForPlugin } = useChannels();
  const [busy, setBusy] = useState(false);
  const existing = channels.find((channel) => channel.pluginId === pluginId) ?? null;

  async function openOrAddChannel() {
    if (busy) {
      return;
    }

    setBusy(true);

    try {
      const channel = await createChannelForPlugin(pluginId, pluginName);
      router.navigate(`/channels/${encodeURIComponent(channel.id)}` as Href);
    } catch (error) {
      Alert.alert(
        'Could not add channel',
        error instanceof Error ? error.message : 'Please try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <GlassView style={styles.card}>
      <View style={styles.cardHeading}>
        <View style={styles.cardIcon}>
          <Ionicons name="albums-outline" size={20} color={colors.accent} />
        </View>
        <View style={styles.cardHeadingText}>
          <AppText style={styles.cardTitle}>Channel</AppText>
          <AppText style={styles.muted}>
            {existing
              ? `“#${existing.name}” is this plugin’s channel. Its posts and scoped turns live there.`
              : 'Give this plugin a channel for its updates and scoped chats.'}
          </AppText>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          existing ? `Open #${existing.name} channel` : `Add ${pluginName} as a channel`
        }
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={() => void openOrAddChannel()}
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.onInverse} />
        ) : (
          <AppText style={styles.primaryButtonText}>
            {existing ? 'Open channel' : 'Add as channel'}
          </AppText>
        )}
      </Pressable>
    </GlassView>
  );
}

function DiagnosticsPanel() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const snapshot = usePluginSnapshot();
  const platform = usePluginPlatform();

  if (!platform) {
    return null;
  }

  return (
    <GlassView style={styles.card}>
      <View style={styles.cardHeading}>
        <View style={styles.cardIcon}>
          <Ionicons name="pulse-outline" size={20} color={colors.accent} />
        </View>
        <View style={styles.cardHeadingText}>
          <AppText style={styles.cardTitle}>Plugin platform health</AppText>
          <AppText style={styles.muted}>
            Live state from the unified registry. No plugin code runs in this panel.
          </AppText>
        </View>
      </View>

      <View style={styles.statGrid}>
        <DiagnosticStat label="Installed" value={snapshot.stats.installed} />
        <DiagnosticStat label="Running" value={snapshot.stats.running} />
        <DiagnosticStat label="Errors" value={snapshot.stats.errors} />
        <DiagnosticStat label="Updates" value={snapshot.stats.updates} />
      </View>

      <View style={styles.diagList}>
        {snapshot.summaries
          .filter((summary) => summary.status !== 'available')
          .map((summary) => (
            <View
              key={summary.manifest.pluginId}
              style={styles.diagRow}
            >
              <View
                style={[
                  styles.diagDot,
                  {
                    backgroundColor:
                      summary.status === 'running'
                        ? colors.success
                        : summary.status === 'error'
                          ? colors.danger
                          : colors.textFaint,
                  },
                ]}
              />
              <AppText numberOfLines={1} style={styles.diagName}>
                {summary.manifest.name}
              </AppText>
              <AppText style={styles.diagState}>{summary.status}</AppText>
            </View>
          ))}
      </View>

      <AppText style={styles.muted}>
        Bootstrap:{' '}
        {snapshot.stats.bootstrapMs !== null
          ? `${snapshot.stats.bootstrapMs} ms`
          : 'not finished'}{' '}
        · Audit log lives in each plugin&apos;s detail screen.
      </AppText>
    </GlassView>
  );
}

function DiagnosticStat({ label, value }: { label: string; value: number }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.stat}>
      <AppText style={styles.statValue}>{value}</AppText>
      <AppText style={styles.statLabel}>{label}</AppText>
    </View>
  );
}

const makeStyles = ({ colors, glass }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      paddingHorizontal: spacing.md,
      gap: spacing.md,
    },
    backLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      alignSelf: 'flex-start',
    },
    backLinkText: {
      color: colors.accent,
      fontSize: 12,
      fontWeight: '600',
    },
    card: {
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    cardHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    cardIcon: {
      width: 42,
      height: 42,
      borderRadius: 14,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardHeadingText: {
      flex: 1,
      gap: 2,
    },
    cardTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    muted: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 16,
    },
    body: {
      color: colors.text,
      fontSize: 13,
      lineHeight: 19,
    },
    actionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
    },
    secondaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: spacing.md,
      paddingVertical: 8,
    },
    secondaryButtonText: {
      color: colors.accent,
      fontSize: 11,
      fontWeight: '700',
    },
    primaryButton: {
      alignSelf: 'flex-start',
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      paddingHorizontal: spacing.md,
      paddingVertical: 9,
    },
    primaryButtonText: {
      color: colors.onInverse,
      fontSize: 12,
      fontWeight: '700',
    },
    disabledRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    disabledText: {
      flex: 1,
      gap: 2,
    },
    widgetGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    widget: {
      flexGrow: 1,
      flexBasis: '45%',
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: 3,
    },
    widgetTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    widgetBody: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 16,
    },
    widgetMeta: {
      color: colors.textFaint,
      fontSize: 9,
      marginTop: 2,
    },
    permissionList: {
      gap: spacing.xs,
    },
    permissionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    permissionText: {
      color: colors.textMuted,
      fontSize: 12,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    footerText: {
      color: colors.textFaint,
      fontSize: 10,
    },
    footerLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    footerLinkText: {
      color: colors.accent,
      fontSize: 11,
      fontWeight: '600',
    },
    statGrid: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    stat: {
      flex: 1,
      alignItems: 'center',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: glass.border,
      backgroundColor: glass.fillSoft,
      paddingVertical: spacing.sm,
    },
    statValue: {
      color: colors.text,
      fontSize: 19,
      fontWeight: '700',
    },
    statLabel: {
      color: colors.textMuted,
      fontSize: 9,
      fontWeight: '600',
    },
    diagList: {
      gap: spacing.xs,
    },
    diagRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    diagDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    diagName: {
      flex: 1,
      color: colors.text,
      fontSize: 11,
    },
    diagState: {
      color: colors.textFaint,
      fontSize: 10,
    },
    pressed: {
      opacity: 0.78,
    },
  });
