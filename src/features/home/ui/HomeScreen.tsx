import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { FormError } from '@/shared/ui/FormError';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { UndoSnackbar } from '@/shared/ui/UndoSnackbar';
import { AccountSheet, AppTopBar, appTopBarHeight, useBottomContentInset } from '@/features/navigation';
import { Skeleton } from '@/shared/ui/Skeleton';
import { TaskGroupSection, TaskItem } from '@/features/tasks';
import { useSession } from '@/platform/auth/context';
import { usePluginSnapshot } from '@/features/plugins';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { isAiConfigured, loadAiSettings } from '@/engine/ai/settings';
import { haptic } from '@/platform/haptics/haptics';
import { animateNextLayout } from '@/shared/utils/layout-animation';
import { loadMonitorSettings, saveMonitorSettings } from '@/engine/monitoring/settings';
import { DIAGNOSTICS_PLUGIN_ID } from '@/engine/plugins/builtins';
import { completeTask, listTasks, reopenTask, type Task } from '@/engine/tasks/tasks';
import {
  listAgentTaskAttemptTaskIds,
  listAgentTasks,
  updateAgentTaskStatus,
} from '@/engine/agent-runtime/task-manager';
import type { AgentTask } from '@/engine/agent-runtime/types';
import { buildTaskGroups, isUserVisibleTask, priorityWording } from '@/engine/tasks/task-workspace';
import { layout, radius, spacing } from '@/shared/theme/theme';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();
}

export default function HomeScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const bottomInset = useBottomContentInset();
  const { user } = useSession();
  const snapshot = usePluginSnapshot();
  const { open: openSidebar } = useSidebar();
  const reducedMotion = useReducedMotion();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [aiReady, setAiReady] = useState(false);
  const [monitoringEnabled, setMonitoringEnabled] = useState(true);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentTasks, setAgentTasks] = useState<AgentTask[]>([]);
  const [monitoringDismissed, setMonitoringDismissed] = useState(false);
  const [accountSheetVisible, setAccountSheetVisible] = useState(false);
  const [undoAgentTask, setUndoAgentTask] = useState<AgentTask | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [needsSectionY, setNeedsSectionY] = useState(0);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!user) return;

    try {
      const [nextTasks, settings, monitorSettings, agent, attemptTaskIds] =
        await Promise.all([
          listTasks(db, user.id, { status: 'open', limit: 5 }),
          loadAiSettings(),
          loadMonitorSettings(),
          listAgentTasks(db, user.id, 200),
          listAgentTaskAttemptTaskIds(db, user.id),
        ]);

      setTasks(nextTasks);
      setAgentTasks(
        agent.filter((task) =>
          isUserVisibleTask(task, { hasAttempts: attemptTaskIds.has(task.id) })
        )
      );
      setAiReady(isAiConfigured(settings));
      setMonitoringEnabled(monitorSettings.enabled);
      setError(null);
    } catch (loadError) {
      console.warn('Could not load the dashboard.', loadError);
      setError('Could not load your dashboard. Pull to refresh or try again.');
    } finally {
      setIsLoaded(true);
    }
  }, [db, user]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  useEffect(
    () => () => {
      if (undoTimer.current) {
        clearTimeout(undoTimer.current);
      }
    },
    []
  );


  const agentGroups = useMemo(() => buildTaskGroups(agentTasks), [agentTasks]);
  const needsGroups = useMemo(
    () =>
      agentGroups.filter(
        (group) =>
          group.count > 0 && (group.id === 'needs-input' || group.id === 'ready-for-review')
      ),
    [agentGroups]
  );
  const needsInputCount = agentGroups.find((group) => group.id === 'needs-input')?.count ?? 0;
  const readyReviewCount = agentGroups.find((group) => group.id === 'ready-for-review')?.count ?? 0;
  const workingCount = agentGroups.find((group) => group.id === 'working')?.count ?? 0;
  const workingTitle = agentGroups.find((group) => group.id === 'working')?.tasks[0]?.title;
  const pillState =
    needsInputCount > 0
      ? 'needs'
      : readyReviewCount > 0
        ? 'ready'
        : workingCount > 0
          ? 'working'
          : 'idle';
  const priorityTitle =
    needsInputCount > 0 || readyReviewCount > 0
      ? priorityWording({ needsInput: needsInputCount, readyForReview: readyReviewCount })
      : workingCount > 0
        ? 'Working on it'
        : '';

  useEffect(() => {
    if (!reducedMotion) {
      animateNextLayout();
    }
  }, [pillState, reducedMotion]);

  if (!user) return null;

  const firstName = user.name.split(/\s+/)[0] ?? user.name;
  const displayFirstName = firstName.charAt(0).toUpperCase() + firstName.slice(1);
  const initials = getInitials(user.name);

  const pluginNeedsAttention = snapshot.stats.errors > 0 || snapshot.stats.updates > 0;
  const visibleWidgets = snapshot.widgets.filter((widget) => {
    if (!widget.title?.trim() || !widget.description?.trim()) return false;
    if (widget.pluginId === DIAGNOSTICS_PLUGIN_ID && widget.id === 'plugin-health') {
      return pluginNeedsAttention;
    }
    return true;
  });

  function scrollToNeeds() {
    scrollRef.current?.scrollTo({
      y: Math.max(needsSectionY - 12, 0),
      animated: !reducedMotion,
    });
  }

  /** Opens the agent chat, optionally pre-filling the composer (the user still taps send). */
  function openChat(prompt?: string) {
    if (!prompt) {
      router.navigate('/chat');
      return;
    }

    router.navigate(`/chat?prompt=${encodeURIComponent(prompt)}&t=${Date.now()}` as Href);
  }

  async function enableMonitoring() {
    try {
      const current = await loadMonitorSettings();
      await saveMonitorSettings({ ...current, enabled: true });
      setMonitoringEnabled(true);
      haptic('success');
    } catch {
      setError('Could not turn on monitoring. Try again from Settings.');
    }
  }

  async function refresh() {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  }

  async function toggleTask(task: Task) {
    if (!user) return;

    // Home only lists open tasks, so completing removes the row immediately
    // instead of waiting for the refetch to replace the whole list.
    if (task.status !== 'done') {
      if (!reducedMotion) {
        animateNextLayout();
      }

      setTasks((previous) => previous.filter((entry) => entry.id !== task.id));
      haptic('success');
    }

    try {
      if (task.status === 'done') {
        await reopenTask(db, user.id, task.id);
      } else {
        await completeTask(db, user.id, task.id);
      }
      await load();
    } catch (toggleError) {
      console.warn('Could not update the task.', toggleError);
      setError('Could not update that task. It has been restored.');
      await load();
    }
  }

  function clearAgentUndo() {
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }

    setUndoAgentTask(null);
  }

  function showAgentUndo(task: AgentTask) {
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
    }

    setUndoAgentTask(task);
    undoTimer.current = setTimeout(() => {
      undoTimer.current = null;
      setUndoAgentTask(null);
    }, 5_000);
  }

  async function resolveAgentTask(task: AgentTask) {
    if (!user) return;

    try {
      await updateAgentTaskStatus(db, task.id, 'completed', {
        phase: 'done',
        finishedAt: Date.now(),
        nextRunAt: null,
        leaseOwner: null,
        leaseUntil: null,
        error: null,
      });

      haptic('success');

      if (!reducedMotion) {
        animateNextLayout();
      }

      showAgentUndo(task);
      await load();
    } catch (resolveError) {
      console.warn('Could not resolve the agent task.', resolveError);
      setError('Could not resolve that task. Try again.');
      await load();
    }
  }

  async function undoAgentResolve() {
    const task = undoAgentTask;
    clearAgentUndo();

    if (!task || !user) return;

    try {
      await updateAgentTaskStatus(db, task.id, 'needs_review', {
        phase: 'verify',
        finishedAt: null,
        nextRunAt: null,
        leaseOwner: null,
        leaseUntil: null,
        error: null,
      });
      haptic('light');
      await load();
    } catch (undoError) {
      console.warn('Could not undo the resolution.', undoError);
      setError('Could not undo. Pull to refresh and try again.');
    }
  }

  return (
    <View style={styles.root}>
      <GlassBackdrop />

      <AppTopBar
        variant="root"
        floating
        onMenu={openSidebar}
        onLogoPress={() => scrollRef.current?.scrollTo({ y: 0, animated: !reducedMotion })}
        onContextPress={
          pillState === 'needs' || pillState === 'ready' ? scrollToNeeds : undefined
        }
        onAccount={() => setAccountSheetVisible(true)}
        initials={displayFirstName.charAt(0)}
        elevated={scrolled}
        context={
          pillState === 'idle'
            ? undefined
            : {
                title: priorityTitle,
                subtitle:
                  pillState === 'working'
                    ? workingTitle ?? 'Drafting the next step…'
                    : 'Tap to review',
                state: pillState,
              }
        }
      />
      <AccountSheet
        visible={accountSheetVisible}
        onClose={() => setAccountSheetVisible(false)}
        initials={initials}
      />

      <ScrollView
        ref={scrollRef}
        onScroll={(event) => {
          const next = event.nativeEvent.contentOffset.y > 8;
          if (next !== scrolled) setScrolled(next);
        }}
        scrollEventThrottle={100}
        contentContainerStyle={[
          styles.content,
          { paddingTop: appTopBarHeight(insets.top) + spacing.xs, paddingBottom: bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              void refresh();
            }}
            tintColor={colors.accent}
            colors={[colors.accent]}
            progressBackgroundColor={colors.surface}
          />
        }
      >
        {/* Greeting */}
        <AppText
          accessibilityRole="header"
          adjustsFontSizeToFit
          minimumFontScale={0.7}
          numberOfLines={2}
          variant="greeting"
          style={styles.greeting}
        >
          {getGreeting()}, {displayFirstName}
        </AppText>
        <AppText variant="body" tone="muted" style={styles.subGreeting}>
          {!isLoaded
            ? 'Checking your agent…'
            : aiReady
              ? 'Master Agent · AI ready'
              : 'Master Agent · local mode'}
        </AppText>

        {error ? (
          <View style={styles.errorWrap}>
            <FormError message={error} onDismiss={() => setError(null)} />
          </View>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Tell Orbit what you want to do"
          onPress={() => openChat()}
          style={({ pressed }) => [styles.promptField, pressed && styles.pressed]}
        >
          <Ionicons name="sparkles" size={16} color={colors.accent} />
          <AppText style={styles.promptPlaceholder}>Tell Orbit what you want to do…</AppText>
        </Pressable>

        {isLoaded && !aiReady ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Connect an AI provider in settings"
            onPress={() => router.navigate('/settings')}
            style={({ pressed }) => [styles.connectLink, pressed && styles.pressed]}
          >
            <Ionicons name="key-outline" size={14} color={colors.accent} />
            <AppText style={styles.connectText}>Add an API key to unlock full AI chat</AppText>
          </Pressable>
        ) : null}

        {isLoaded && !monitoringEnabled && !monitoringDismissed ? (
          <View style={styles.monitorBanner} testID="monitor-banner">
            <Ionicons name="scan-outline" size={18} color={colors.accent} />
            <AppText style={styles.monitorBody}>Orbit monitoring is off.</AppText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Turn on Orbit monitoring"
              onPress={() => void enableMonitoring()}
              style={({ pressed }) => [styles.monitorTurnOn, pressed && styles.pressed]}
            >
              <AppText style={styles.monitorTurnOnText}>Turn on</AppText>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss monitoring banner"
              hitSlop={6}
              onPress={() => setMonitoringDismissed(true)}
              style={styles.monitorClose}
            >
              <Ionicons name="close" size={18} color={colors.textMuted} />
            </Pressable>
          </View>
        ) : null}

        {needsGroups.length > 0 ? (
          <View
            onLayout={(event) => setNeedsSectionY(event.nativeEvent.layout.y)}
            style={styles.needsSection}
          >
            <View style={styles.sectionRow}>
              <AppText accessibilityRole="header" style={styles.sectionLabel}>
                Needs you
              </AppText>
            </View>
            {needsGroups.map((group) => (
              <TaskGroupSection
                key={group.id}
                group={group}
                expanded
                selectedTaskId={null}
                onToggle={() => undefined}
                onOpenTask={(task) =>
                  router.push({ pathname: '/task/[id]', params: { id: task.id } } as Href)
                }
                onResolveTask={resolveAgentTask}
              />
            ))}
          </View>
        ) : null}

        {/* Plugin dashboard widgets: only running plugins with granted ui.contribute reach here. */}
        {visibleWidgets.length > 0 ? (
          <View style={styles.pluginSection}>
            <View style={styles.sectionRow}>
              <AppText accessibilityRole="header" style={styles.sectionLabel}>
                Plugin widgets
              </AppText>
            </View>
            <View style={styles.pluginWidgetRow}>
              {visibleWidgets.map((widget) => (
                <Pressable
                  key={`${widget.pluginId}:${widget.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${widget.title}`}
                  onPress={() =>
                    router.navigate(
                      `/plugin/${encodeURIComponent(widget.pluginId)}` as Href
                    )
                  }
                  style={({ pressed }) => [
                    styles.pluginWidget,
                    pressed && styles.pressed,
                  ]}
                >
                  <AppText style={styles.pluginWidgetTitle}>{widget.title}</AppText>
                  <AppText numberOfLines={3} style={styles.pluginWidgetBody}>
                    {widget.description}
                  </AppText>
                  <AppText numberOfLines={1} style={styles.pluginWidgetMeta}>
                    {widget.pluginName}
                  </AppText>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {!isLoaded ? (
          <>
            <View style={styles.sectionRow}>
              <AppText accessibilityRole="header" style={styles.sectionLabel}>
                Up next
              </AppText>
            </View>
            <View style={styles.list}>
              <Skeleton height={64} radius={radius.md} />
              <Skeleton height={64} radius={radius.md} />
              <Skeleton height={64} radius={radius.md} />
            </View>
          </>
        ) : tasks.length > 0 ? (
          <>
            <View style={styles.sectionRow}>
              <AppText accessibilityRole="header" style={styles.sectionLabel}>
                Up next
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="View all tasks"
                onPress={() => router.navigate('/tasks')}
                hitSlop={12}
              >
                <AppText style={styles.link}>View all</AppText>
              </Pressable>
            </View>
            <View style={styles.list}>
              {tasks.map((task) => (
                <TaskItem key={task.id} task={task} onToggle={toggleTask} />
              ))}
            </View>
          </>
        ) : needsGroups.length === 0 ? (
          <View style={styles.allCaughtUp}>
            <AppText style={styles.caughtUpTitle}>You are all caught up</AppText>
            <AppText style={styles.caughtUpSubtitle}>Ask Orbit above to add a task</AppText>
          </View>
        ) : null}

      </ScrollView>

      {undoAgentTask ? (
        <UndoSnackbar
          message="Task resolved"
          onUndo={() => void undoAgentResolve()}
          bottom={bottomInset + spacing.md}
          undoAccessibilityLabel="Undo resolving task"
        />
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      flexGrow: 1,
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
      paddingHorizontal: spacing.lg,
    },
    greeting: {
      marginTop: spacing.lg,
    },
    subGreeting: {
      marginTop: spacing.sm,
      marginBottom: spacing.md,
    },
    errorWrap: {
      marginBottom: spacing.md,
    },
    connectText: {
      flex: 1,
      color: colors.accent,
      fontSize: 13,
      fontWeight: '600',
    },
    promptField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.surface,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      paddingHorizontal: 18,
      minHeight: 52,
    },
    promptPlaceholder: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 15,
    },
    monitorBody: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    sectionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },
    sectionLabel: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
    link: {
      color: colors.accent,
      fontSize: 14,
      fontWeight: '600',
    },
    list: {
      gap: spacing.sm,
    },
    pluginSection: {
      gap: spacing.xs,
    },
    pluginWidgetRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    pluginWidget: {
      flexGrow: 1,
      flexBasis: '45%',
      minHeight: 96,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      gap: 4,
    },
    pluginWidgetTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    pluginWidgetBody: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    pluginWidgetMeta: {
      color: colors.textFaint,
      fontSize: 10,
      marginTop: 'auto',
    },
    pressed: {
      opacity: 0.8,
    },
    connectLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 44,
      paddingHorizontal: spacing.xs,
    },
    monitorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginVertical: 12,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingLeft: spacing.md,
    },
    monitorTurnOn: {
      minHeight: 44,
      minWidth: 48,
      paddingHorizontal: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    monitorTurnOnText: {
      color: colors.accent,
      fontSize: 13,
      fontWeight: '700',
    },
    monitorMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 48,
    },
    monitorClose: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    needsSection: {
      gap: 0,
    },
    allCaughtUp: {
      alignSelf: 'stretch',
      alignItems: 'flex-start',
      gap: 4,
      marginTop: spacing.lg,
      marginBottom: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md + 2,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceAlt,
    },
    caughtUpTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '600',
    },
    caughtUpSubtitle: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
    },
    fab: {
      position: 'absolute',
      right: spacing.lg,
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.inverse,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },});
