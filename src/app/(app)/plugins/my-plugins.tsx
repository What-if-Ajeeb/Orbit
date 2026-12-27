import Ionicons from '@expo/vector-icons/Ionicons';
import { setStringAsync as copyToClipboard } from 'expo-clipboard';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { ChoiceSheet, type ChoiceSheetOption } from '@/shared/ui/ChoiceSheet';
import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SettingsSection } from '@/features/settings';
import { appTopBarHeight, RootTopBar } from '@/features/navigation';
import { StatusPill, type StatusTone } from '@/shared/ui/StatusPill';
import {
  PLUGIN_PLATFORM_LOADING_MESSAGE,
  pluginChatHref,
  pluginChatMention,
  usePluginPlatform,
  usePluginSnapshot,
  useBuilderDrafts,
  useBuilderLogs,
} from '@/features/plugins';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  disableBuilderPlugin,
  enableBuilderPlugin,
  exportBuilderManifest,
  prepareBuilderDraftForPublish,
  uninstallBuilderPlugin,
} from '@/engine/plugins/builder-service';
import { validateAndBuild, type BuilderDraft } from '@/engine/plugins/builder';
import {
  extractPluginChatActions,
  isPluginChatCapable,
} from '@/engine/plugins/chat-context';
import type { PluginSummary } from '@/engine/plugins/types';
import { formatRelative } from '@/shared/utils/dates';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

const INSTALLED_STATUSES = new Set([
  'installed',
  'disabled',
  'enabling',
  'enabled',
  'starting',
  'running',
  'stopping',
  'error',
  'updating',
]);

type ActionTarget =
  | { kind: 'draft'; pluginId: string }
  | { kind: 'local'; pluginId: string };

function draftStatus(draft: BuilderDraft, summary?: PluginSummary | null) {
  if (!summary || !INSTALLED_STATUSES.has(summary.status)) {
    return { label: 'Draft', tone: 'warning' as StatusTone };
  }

  if (summary.status === 'running' || summary.status === 'enabled') {
    return { label: 'Installed · On', tone: 'success' as StatusTone };
  }

  if (summary.status === 'disabled') {
    return { label: 'Installed · Off', tone: 'neutral' as StatusTone };
  }

  if (summary.status === 'error') {
    return { label: 'Error', tone: 'danger' as StatusTone };
  }

  return { label: 'Installed', tone: 'info' as StatusTone };
}

export default function MyPluginsScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const snapshot = usePluginSnapshot();
  const platform = usePluginPlatform();
  const drafts = useBuilderDrafts();
  const logs = useBuilderLogs('');
  const reloadDrafts = drafts.reload;
  const reloadLogs = logs.reload;
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null);
  const [copiedMentionId, setCopiedMentionId] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void reloadDrafts();
      void reloadLogs().catch((loadError: unknown) => {
        console.warn('Could not load builder logs.', loadError);
      });
    }, [reloadDrafts, reloadLogs])
  );

  const summaries = useMemo(() => {
    const map = new Map<string, PluginSummary>();
    for (const summary of snapshot.summaries) {
      map.set(summary.manifest.pluginId, summary);
    }
    return map;
  }, [snapshot.summaries]);

  const localInstalled = useMemo(
    () =>
      snapshot.summaries.filter(
        (summary) =>
          summary.trustLevel === 'local' &&
          INSTALLED_STATUSES.has(summary.status) &&
          !drafts.drafts.some((draft) => draft.pluginId === summary.manifest.pluginId)
      ),
    [snapshot.summaries, drafts.drafts]
  );

  const chatPlugins = useMemo(
    () =>
      snapshot.summaries
        .filter(
          (summary) =>
            summary.trustLevel === 'local' &&
            INSTALLED_STATUSES.has(summary.status) &&
            isPluginChatCapable(summary.manifest)
        )
        .sort((left, right) =>
          left.manifest.name.localeCompare(right.manifest.name)
        ),
    [snapshot.summaries]
  );

  function summaryChatReady(summary: PluginSummary): boolean {
    return summary.enabled === true && summary.status === 'running';
  }

  function openPluginChat(summary: PluginSummary) {
    router.navigate(
      pluginChatHref({
        id: summary.manifest.pluginId,
        name: summary.manifest.name,
      }) as Href
    );
  }

  function copyPluginMention(summary: PluginSummary) {
    const mention = pluginChatMention({
      id: summary.manifest.pluginId,
      name: summary.manifest.name,
    });
    void copyToClipboard(mention).then(() => {
      setCopiedMentionId(summary.manifest.pluginId);
      setTimeout(() => {
        setCopiedMentionId((current) =>
          current === summary.manifest.pluginId ? null : current
        );
      }, 2_000);
    });
  }

  function openBuilder(pluginId?: string) {
    router.push(
      (pluginId
        ? `/plugins/builder?pluginId=${encodeURIComponent(pluginId)}`
        : '/plugins/builder') as Href
    );
  }

  function openDetail(pluginId: string) {
    router.navigate(`/plugins/${encodeURIComponent(pluginId)}` as Href);
  }

  function showError(message: string) {
    setError(message);
  }

  async function run(id: string, label: string, task: () => Promise<void>) {
    if (busyRef.current) return;

    busyRef.current = true;
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await task();
      await reloadLogs().catch((loadError: unknown) => {
        console.warn('Could not load builder logs.', loadError);
      });
    } catch (taskError) {
      showError(
        taskError instanceof Error ? taskError.message : `${label} failed.`
      );
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }

  function confirmDelete(draft: BuilderDraft) {
    Alert.alert(
      'Delete draft?',
      `“${draft.name || draft.pluginId}” will be removed from this device. Installed copies are not affected.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void run(draft.pluginId, 'Delete', async () => {
              await drafts.remove(draft.pluginId);
              setNotice('Draft deleted.');
            });
          },
        },
      ]
    );
  }

  /** Waits for the action sheet to dismiss before presenting a native dialog. */
  function afterSheetClose(task: () => void) {
    setTimeout(task, 200);
  }

  function confirmUninstall(pluginId: string, name: string) {
    Alert.alert(
      'Uninstall plugin?',
      `“${name}” will be disabled and removed from this device. Its draft is kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Uninstall',
          style: 'destructive',
          onPress: () => {
            void run(pluginId, 'Uninstall', async () => {
              if (!platform) {
                throw new Error(PLUGIN_PLATFORM_LOADING_MESSAGE);
              }

              const result = await uninstallBuilderPlugin(
                platform,
                pluginId
              );
              if (!result.ok) throw new Error(result.errors[0] ?? 'Uninstall failed.');
              setNotice('Plugin uninstalled.');
            });
          },
        },
      ]
    );
  }

  function toggleLocalPlugin(pluginId: string, enable: boolean) {
    void run(pluginId, enable ? 'Enable' : 'Disable', async () => {
      if (!platform) {
        throw new Error(PLUGIN_PLATFORM_LOADING_MESSAGE);
      }

      const result = enable
        ? await enableBuilderPlugin(platform, pluginId)
        : await disableBuilderPlugin(platform, pluginId);

      if (!result.ok) {
        throw new Error(
          result.errors[0] ?? `${enable ? 'Enable' : 'Disable'} failed.`
        );
      }

      setNotice(enable ? 'Plugin enabled.' : 'Plugin disabled.');
    });
  }

  function duplicateDraft(draft: BuilderDraft) {
    void run(draft.pluginId, 'Duplicate', async () => {
      const base = `${draft.pluginId}-copy`;
      let newId = base;
      let suffix = 2;
      const ids = new Set(drafts.drafts.map((entry) => entry.pluginId));

      while (ids.has(newId)) {
        newId = `${base}-${suffix}`;
        suffix += 1;
      }

      await drafts.duplicate(
        draft.pluginId,
        newId,
        `${draft.name || draft.pluginId} copy`
      );
      setNotice('Draft duplicated.');
    });
  }

  function exportDraft(draft: BuilderDraft) {
    void run(draft.pluginId, 'Export', async () => {
      const json = exportBuilderManifest(draft);
      await copyToClipboard(json);
      setNotice('Canonical manifest copied to clipboard.');
    });
  }

  function prepareDraft(draft: BuilderDraft) {
    void run(draft.pluginId, 'Prepare', async () => {
      const prepared = prepareBuilderDraftForPublish(draft);
      await drafts.save(prepared);
      setNotice(
        'Marked ready for review. Publishing is a separate, reviewed step.'
      );
    });
  }

  function handleAction(actionId: string) {
    const target = actionTarget;
    setActionTarget(null);

    if (!target) {
      return;
    }

    if (target.kind === 'draft') {
      const draft = drafts.drafts.find(
        (entry) => entry.pluginId === target.pluginId
      );

      if (!draft) {
        showError('That draft is no longer available.');
        return;
      }

      switch (actionId) {
        case 'edit':
          openBuilder(draft.pluginId);
          break;
        case 'duplicate':
          duplicateDraft(draft);
          break;
        case 'export':
          exportDraft(draft);
          break;
        case 'prepare':
          prepareDraft(draft);
          break;
        case 'chat': {
          const summary = summaries.get(draft.pluginId) ?? null;
          if (summary && summaryChatReady(summary)) {
            openPluginChat(summary);
          } else {
            showError('Enable this plugin before using it in chat.');
          }
          break;
        }
        case 'detail':
          openDetail(draft.pluginId);
          break;
        case 'enable':
          toggleLocalPlugin(draft.pluginId, true);
          break;
        case 'disable':
          toggleLocalPlugin(draft.pluginId, false);
          break;
        case 'uninstall':
          afterSheetClose(() =>
            confirmUninstall(draft.pluginId, draft.name || draft.pluginId)
          );
          break;
        case 'delete':
          afterSheetClose(() => confirmDelete(draft));
          break;
      }

      return;
    }

    const summary = summaries.get(target.pluginId);

    if (!summary) {
      showError('That plugin is no longer available.');
      return;
    }

    switch (actionId) {
      case 'chat':
        if (summaryChatReady(summary)) {
          openPluginChat(summary);
        } else {
          showError('Enable this plugin before using it in chat.');
        }
        break;
      case 'detail':
        openDetail(summary.manifest.pluginId);
        break;
      case 'enable':
        toggleLocalPlugin(summary.manifest.pluginId, true);
        break;
      case 'disable':
        toggleLocalPlugin(summary.manifest.pluginId, false);
        break;
      case 'uninstall':
        afterSheetClose(() =>
          confirmUninstall(summary.manifest.pluginId, summary.manifest.name)
        );
        break;
    }
  }

  const actionSheet = useMemo(() => {
    if (!actionTarget) {
      return null;
    }

    if (actionTarget.kind === 'draft') {
      const draft = drafts.drafts.find(
        (entry) => entry.pluginId === actionTarget.pluginId
      );

      if (!draft) {
        return null;
      }

      const summary = summaries.get(draft.pluginId) ?? null;
      const installed = Boolean(
        summary && INSTALLED_STATUSES.has(summary.status)
      );
      const enabled =
        summary?.status === 'running' || summary?.status === 'enabled';
      const options: ChoiceSheetOption[] = [
        { id: 'edit', label: 'Edit draft', icon: 'create-outline' },
        { id: 'duplicate', label: 'Duplicate draft', icon: 'copy-outline' },
        { id: 'export', label: 'Export manifest', icon: 'share-outline' },
        {
          id: 'prepare',
          label: 'Prepare for publishing',
          icon: 'checkmark-done-outline',
        },
      ];

      if (installed) {
        if (summary && summaryChatReady(summary)) {
          options.push({
            id: 'chat',
            label: 'Use in chat',
            icon: 'chatbubbles-outline',
          });
        }
        options.push(
          {
            id: 'detail',
            label: 'Execution history & logs',
            icon: 'time-outline',
          },
          enabled
            ? { id: 'disable', label: 'Disable plugin', icon: 'pause-outline' }
            : { id: 'enable', label: 'Enable plugin', icon: 'play-outline' },
          {
            id: 'uninstall',
            label: 'Uninstall plugin',
            icon: 'trash-outline',
            danger: true,
          }
        );
      }

      options.push({
        id: 'delete',
        label: 'Delete draft',
        icon: 'close-circle-outline',
        danger: true,
      });

      return {
        title: draft.name || draft.pluginId,
        message: 'Choose an action.',
        options,
      };
    }

    const summary = summaries.get(actionTarget.pluginId);

    if (!summary) {
      return null;
    }

    const enabled =
      summary.status === 'running' || summary.status === 'enabled';
    const options: ChoiceSheetOption[] = [
      ...(summaryChatReady(summary)
        ? [
            {
              id: 'chat',
              label: 'Use in chat',
              icon: 'chatbubbles-outline' as const,
            },
          ]
        : []),
      { id: 'detail', label: 'View details', icon: 'information-circle-outline' },
      enabled
        ? { id: 'disable', label: 'Disable plugin', icon: 'pause-outline' }
        : { id: 'enable', label: 'Enable plugin', icon: 'play-outline' },
      {
        id: 'uninstall',
        label: 'Uninstall plugin',
        icon: 'trash-outline',
        danger: true,
      },
    ];

    return {
      title: summary.manifest.name,
      message: 'Choose an action.',
      options,
    };
  }, [actionTarget, drafts.drafts, summaries]);

  return (
    <View style={styles.root}>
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
          title="My Plugins"
          subtitle="Locally built plugins, drafts and their lifecycle."
        />

        <View style={styles.ctaRow}>
          <Button
            label="Create Plugin"
            onPress={() => openBuilder()}
            style={styles.ctaButton}
          />
          <Button
            label="Installed plugins"
            variant="secondary"
            onPress={() => router.navigate('/plugins' as Href)}
            style={styles.ctaButton}
          />
        </View>

        {error ? (
          <View style={[styles.banner, styles.bannerError]}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <AppText style={styles.bannerErrorText}>{error}</AppText>
          </View>
        ) : null}
        {notice ? (
          <View style={[styles.banner, styles.bannerNotice]}>
            <Ionicons name="checkmark-circle-outline" size={16} color={colors.success} />
            <AppText style={styles.bannerNoticeText}>{notice}</AppText>
          </View>
        ) : null}

        <BuilderInfoNote />

        <SettingsSection
          title="Drafts"
          description="Builder drafts are saved on this device and never run installed code."
          action={
            <AppText style={styles.count}>
              {drafts.drafts.length} draft{drafts.drafts.length === 1 ? '' : 's'}
            </AppText>
          }
        >
          {drafts.error ? (
            <AppText accessibilityRole="alert" style={styles.inlineError}>
              {drafts.error}
            </AppText>
          ) : null}
          {drafts.loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.accent} />
              <AppText style={styles.loadingText}>Loading drafts…</AppText>
            </View>
          ) : drafts.drafts.length === 0 ? (
            <EmptyState
              icon="hammer-outline"
              title="No drafts yet"
              message="Create a plugin to start a new draft. Drafts stay editable until you install them."
              actionLabel="Create Plugin"
              onAction={() => openBuilder()}
            />
          ) : (
            <View style={styles.list}>
              {drafts.drafts.map((draft) => {
                const summary = summaries.get(draft.pluginId) ?? null;
                const status = draftStatus(draft, summary);
                const validation = validateAndBuild(draft);
                const busy = busyId === draft.pluginId;

                return (
                  <GlassView key={draft.pluginId} style={styles.card}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${draft.name || draft.pluginId}`}
                      onPress={() => openBuilder(draft.pluginId)}
                      style={({ pressed }) => [styles.cardMain, pressed && styles.pressed]}
                    >
                      <View style={styles.iconWrap}>
                        <Ionicons
                          name="hammer-outline"
                          size={21}
                          color={colors.accent}
                        />
                      </View>
                      <View style={styles.cardText}>
                        <View style={styles.titleRow}>
                          <AppText numberOfLines={1} style={styles.name}>
                            {draft.name || draft.pluginId}
                          </AppText>
                          <StatusPill label={status.label} tone={status.tone} />
                        </View>
                        <AppText numberOfLines={2} style={styles.description}>
                          {draft.description || 'No description yet.'}
                        </AppText>
                        <AppText numberOfLines={1} style={styles.meta}>
                          v{draft.version} · {draft.actions.length} action
                          {draft.actions.length === 1 ? '' : 's'} · updated{' '}
                          {formatRelative(draft.updatedAt)}
                        </AppText>
                        <View style={styles.validationRow}>
                          <Ionicons
                            name={validation.ok ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                            size={13}
                            color={validation.ok ? colors.success : colors.danger}
                          />
                          <AppText
                            style={[
                              styles.validationText,
                              { color: validation.ok ? colors.success : colors.danger },
                            ]}
                          >
                            {validation.ok
                              ? 'Ready to install'
                              : `${validation.errors.length} issue${validation.errors.length === 1 ? '' : 's'} to fix`}
                          </AppText>
                          {draft.preparedForPublish ? (
                            <AppText style={styles.reviewTag}>Review ready</AppText>
                          ) : null}
                        </View>
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Actions for ${draft.name || draft.pluginId}`}
                      disabled={busy}
                      onPress={() =>
                        setActionTarget({ kind: 'draft', pluginId: draft.pluginId })
                      }
                      style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color={colors.accent} />
                      ) : (
                        <Ionicons name="ellipsis-vertical" size={18} color={colors.textMuted} />
                      )}
                    </Pressable>
                  </GlassView>
                );
              })}
            </View>
          )}
        </SettingsSection>

        <SettingsSection
          title="Installed local plugins"
          description="Built on this device. Permissions stay default-deny until you enable them."
        >
          {localInstalled.length === 0 ? (
            <AppText style={styles.emptyHint}>
              No installed local plugins without a draft. Build and install a draft to see it here.
            </AppText>
          ) : (
            <View style={styles.list}>
              {localInstalled.map((summary) => (
                <GlassView key={summary.manifest.pluginId} style={styles.card}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openDetail(summary.manifest.pluginId)}
                    style={({ pressed }) => [styles.cardMain, pressed && styles.pressed]}
                  >
                    <View style={styles.iconWrap}>
                      <Ionicons
                        name="extension-puzzle-outline"
                        size={21}
                        color={colors.accent}
                      />
                    </View>
                    <View style={styles.cardText}>
                      <AppText numberOfLines={1} style={styles.name}>
                        {summary.manifest.name}
                      </AppText>
                      <AppText numberOfLines={2} style={styles.description}>
                        {summary.manifest.description}
                      </AppText>
                      <AppText style={styles.meta}>
                        v{summary.manifest.version} · local
                      </AppText>
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Actions for ${summary.manifest.name}`}
                    disabled={busyId === summary.manifest.pluginId}
                    onPress={() =>
                      setActionTarget({
                        kind: 'local',
                        pluginId: summary.manifest.pluginId,
                      })
                    }
                    style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}
                  >
                    {busyId === summary.manifest.pluginId ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : (
                      <Ionicons name="ellipsis-vertical" size={18} color={colors.textMuted} />
                    )}
                  </Pressable>
                </GlassView>
              ))}
            </View>
          )}
        </SettingsSection>

        <SettingsSection
          title="Use in chat"
          description="Local plugins ORBIT can recognize in chat. Mention a plugin to focus the turn; declared actions stay guidance metadata."
        >
          {chatPlugins.length === 0 ? (
            <AppText style={styles.emptyHint}>
              Install a local plugin with actions to use it in chat.
            </AppText>
          ) : (
            <View style={styles.list}>
              {chatPlugins.map((summary) => {
                const id = summary.manifest.pluginId;
                const name = summary.manifest.name;
                const ready = summaryChatReady(summary);
                const mention = pluginChatMention({ id, name });
                const actions = extractPluginChatActions(summary.manifest);
                const copied = copiedMentionId === id;

                return (
                  <GlassView key={id} style={styles.chatCard}>
                    <View style={styles.chatCardBody}>
                      <View style={styles.titleRow}>
                        <AppText numberOfLines={1} style={styles.name}>
                          {name}
                        </AppText>
                        <StatusPill
                          label={
                            ready
                              ? 'Running · ready'
                              : summary.status === 'disabled'
                                ? 'Disabled · enable first'
                                : 'Not running'
                          }
                          tone={ready ? 'success' : 'neutral'}
                        />
                      </View>
                      <AppText numberOfLines={2} style={styles.description}>
                        {summary.manifest.description || 'No description.'}
                      </AppText>
                      <View style={styles.mentionRow}>
                        <AppText selectable style={styles.mentionToken}>
                          {mention}
                        </AppText>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Copy mention for ${name}`}
                          onPress={() => copyPluginMention(summary)}
                          style={({ pressed }) => [
                            styles.copyChip,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Ionicons
                            name={copied ? 'checkmark' : 'copy-outline'}
                            size={13}
                            color={colors.accent}
                          />
                          <AppText style={styles.copyChipText}>
                            {copied ? 'Copied' : 'Copy'}
                          </AppText>
                        </Pressable>
                      </View>
                      {actions.length > 0 ? (
                        actions.slice(0, 3).map((action) => (
                          <AppText
                            key={action.name}
                            numberOfLines={2}
                            style={styles.chatActionText}
                          >
                            {action.name}
                            {action.description ? ` — ${action.description}` : ''}
                          </AppText>
                        ))
                      ) : (
                        <AppText style={styles.chatActionText}>
                          Contributes callable agent tools while running.
                        </AppText>
                      )}
                      <View style={styles.chatButtons}>
                        <Button
                          label="Open chat"
                          variant="secondary"
                          disabled={!ready}
                          onPress={() => openPluginChat(summary)}
                        />
                      </View>
                    </View>
                  </GlassView>
                );
              })}
            </View>
          )}
        </SettingsSection>

        <SettingsSection
          title="Builder activity"
          description="Recent install, enable, test and error events. Values are redacted."
          action={
            logs.logs.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear builder activity"
                onPress={() => {
                  setError(null);
                  setNotice(null);
                  void logs.clear().catch((clearError: unknown) => {
                    console.warn('Could not clear builder activity.', clearError);
                  });
                }}
                style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}
              >
                <AppText style={styles.clearText}>Clear</AppText>
              </Pressable>
            ) : null
          }
        >
          {logs.error ? (
            <AppText accessibilityRole="alert" style={styles.inlineError}>
              {logs.error}
            </AppText>
          ) : null}
          {logs.loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.accent} />
              <AppText style={styles.loadingText}>Loading activity…</AppText>
            </View>
          ) : logs.logs.length === 0 ? (
            <AppText style={styles.emptyHint}>No builder activity yet.</AppText>
          ) : (
            <View style={styles.list}>
              {logs.logs.slice(0, 20).map((entry) => (
                <View key={entry.id} style={styles.logRow}>
                  <Ionicons
                    name={entry.level === 'error' ? 'alert-circle-outline' : 'information-circle-outline'}
                    size={14}
                    color={entry.level === 'error' ? colors.danger : colors.accent}
                  />
                  <AppText style={styles.logText} numberOfLines={2}>
                    {entry.message}
                  </AppText>
                  <AppText style={styles.logTime}>{formatRelative(entry.at)}</AppText>
                </View>
              ))}
            </View>
          )}
        </SettingsSection>
      </ScrollView>
      <ChoiceSheet
        visible={Boolean(actionSheet)}
        title={actionSheet?.title ?? ''}
        message={actionSheet?.message}
        options={actionSheet?.options ?? []}
        onSelect={handleAction}
        onClose={() => setActionTarget(null)}
        testID="my-plugins-action-sheet"
      />
    </View>
  );
}

function BuilderInfoNote() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  return (
    <View style={[styles.info, { borderColor: colors.border }]}>
      <Ionicons name="information-circle-outline" size={16} color={colors.accent} />
      <AppText style={styles.infoText}>
        Builder plugins are declarative manifests with tool metadata. No generated
        code runs in the app, permissions stay default-deny, and sensitive actions
        still ask for approval.
      </AppText>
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
      paddingHorizontal: spacing.md,
      gap: spacing.md,
    },
    ctaRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    ctaButton: {
      flex: 1,
    },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      padding: spacing.sm,
    },
    bannerError: {
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
    },
    bannerErrorText: {
      flex: 1,
      color: colors.danger,
      ...typography.bodySmall,
    },
    bannerNotice: {
      borderColor: colors.success,
      backgroundColor: colors.successSoft,
    },
    bannerNoticeText: {
      flex: 1,
      color: colors.success,
      ...typography.bodySmall,
    },
    info: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      borderWidth: 1,
      borderRadius: radius.md,
      padding: spacing.sm,
    },
    infoText: {
      flex: 1,
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    count: {
      color: colors.textFaint,
      ...typography.caption,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
    },
    loadingText: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    emptyHint: {
      color: colors.textMuted,
      ...typography.bodySmall,
    },
    inlineError: {
      color: colors.danger,
      ...typography.bodySmall,
    },
    list: {
      gap: spacing.sm,
    },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderRadius: radius.lg,
      padding: spacing.sm + 2,
    },
    cardMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    cardText: {
      flex: 1,
      gap: 3,
    },
    iconWrap: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    name: {
      flexShrink: 1,
      color: colors.text,
      ...typography.body,
      fontWeight: '600',
    },
    description: {
      color: colors.textMuted,
      ...typography.caption,
    },
    meta: {
      color: colors.textFaint,
      ...typography.caption,
    },
    validationRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    validationText: {
      ...typography.caption,
    },
    reviewTag: {
      marginLeft: 'auto',
      color: colors.accent,
      ...typography.caption,
      fontWeight: '600',
    },
    moreButton: {
      minWidth: layout.iconButton,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
    clearButton: {
      minHeight: 32,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
    },
    clearText: {
      color: colors.accent,
      ...typography.caption,
      fontWeight: '600',
    },
    logRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs + 2,
      paddingVertical: 4,
    },
    logText: {
      flex: 1,
      color: colors.textMuted,
      ...typography.caption,
    },
    logTime: {
      color: colors.textFaint,
      ...typography.caption,
      fontSize: 11,
    },
    chatCard: {
      borderRadius: radius.lg,
      padding: spacing.sm + 2,
    },
    chatCardBody: {
      gap: spacing.xs + 2,
    },
    mentionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
    },
    mentionToken: {
      flex: 1,
      color: colors.accent,
      ...typography.bodySmall,
      fontWeight: '600',
    },
    copyChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.accent,
      paddingHorizontal: spacing.xs + 2,
      paddingVertical: 4,
    },
    copyChipText: {
      color: colors.accent,
      ...typography.caption,
      fontWeight: '700',
    },
    chatActionText: {
      color: colors.textMuted,
      ...typography.caption,
    },
    chatButtons: {
      flexDirection: 'row',
      paddingTop: 2,
    },
    pressed: {
      opacity: 0.78,
    },
  });
