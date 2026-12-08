import Ionicons from '@expo/vector-icons/Ionicons';
import { APP_VERSION } from '@/shared/constants/app-version';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FormError } from '@/shared/ui/FormError';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { GlassView } from '@/shared/ui/GlassView';
import { SidebarButton } from '@/components/SidebarButton';
import { Skeleton } from '@/shared/ui/Skeleton';
import { TaskItem } from '@/components/TaskItem';
import { useSession } from '@/platform/auth/context';
import { usePluginSnapshot } from '@/context/plugins';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useBottomContentInset } from '@/hooks/useBottomContentInset';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { isAiConfigured, loadAiSettings } from '@/engine/ai/settings';
import { haptic } from '@/platform/haptics/haptics';
import { animateNextLayout } from '@/shared/utils/layout-animation';
import { loadMonitorSettings } from '@/engine/monitoring/settings';
import { DIAGNOSTICS_PLUGIN_ID } from '@/engine/plugins/builtins';
import { completeTask, getTaskStats, listTasks, reopenTask, type Task, type TaskStats } from '@/lib/tasks';
import { fonts, layout, radius, spacing } from '@/shared/theme/theme';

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

function QuickAction({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.quickAction, pressed && styles.pressed]}
    >
      <View style={styles.quickActionIcon}>
        <Ionicons name={icon} size={20} color={colors.accent} />
      </View>
      <Text style={styles.quickActionLabel} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

function StatCard({ value, label, color, loading }: { value: number; label: string; color: string; loading: boolean }) {
  const styles = useStyles(makeStyles);
  return (
    <GlassView style={styles.statCard}>
      {loading ? (
        <Skeleton width={36} height={26} radius={8} />
      ) : (
        <Text accessibilityLabel={`${value} ${label}`} style={[styles.statValue, { color }]}>
          {value}
        </Text>
      )}
      <Text style={styles.statLabel}>{label}</Text>
    </GlassView>
  );
}

export default function HomeScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomContentInset();
  const { user } = useSession();
  const snapshot = usePluginSnapshot();
  const { open: openSidebar } = useSidebar();
  const reducedMotion = useReducedMotion();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stats, setStats] = useState<TaskStats | null>(null);
  const [aiReady, setAiReady] = useState(false);
  const [monitoringEnabled, setMonitoringEnabled] = useState(true);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;

    try {
      const [nextTasks, nextStats, settings, monitorSettings] = await Promise.all([
        listTasks(db, user.id, { status: 'open', limit: 5 }),
        getTaskStats(db, user.id),
        loadAiSettings(),
        loadMonitorSettings(),
      ]);

      setTasks(nextTasks);
      setStats(nextStats);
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

  if (!user) return null;

  const firstName = user.name.split(/\s+/)[0] ?? user.name;
  const initials = getInitials(user.name);

  const pluginNeedsAttention = snapshot.stats.errors > 0 || snapshot.stats.updates > 0;
  const visibleWidgets = snapshot.widgets.filter((widget) => {
    if (!widget.title?.trim() || !widget.description?.trim()) return false;
    if (widget.pluginId === DIAGNOSTICS_PLUGIN_ID && widget.id === 'plugin-health') {
      return pluginNeedsAttention;
    }
    return true;
  });

  /** Opens the agent chat, optionally pre-filling the composer (the user still taps send). */
  function openChat(prompt?: string) {
    if (!prompt) {
      router.navigate('/chat');
      return;
    }

    router.navigate(`/chat?prompt=${encodeURIComponent(prompt)}&t=${Date.now()}` as Href);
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
      setStats((previous) =>
        previous
          ? {
              ...previous,
              openCount: Math.max(0, previous.openCount - 1),
              doneCount: previous.doneCount + 1,
            }
          : previous
      );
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

  return (
    <View style={styles.root}>
      <GlassBackdrop />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md, paddingBottom: bottomInset },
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
        {/* Top bar */}
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <SidebarButton onPress={openSidebar} />
            <Text accessibilityRole="header" style={styles.wordmark}>
              Orbit
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open account details"
            onPress={() => router.navigate('/settings/account' as Href)}
            style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
          >
            <Text style={styles.avatarText}>{initials || 'O'}</Text>
          </Pressable>
        </View>

        {/* Greeting */}
        <Text accessibilityRole="header" style={styles.greeting}>
          {getGreeting()}, {firstName}
        </Text>
        <Text style={styles.subGreeting}>
          {!isLoaded
            ? 'Checking your day…'
            : stats && stats.dueToday > 0
              ? `You have ${stats.dueToday} task${stats.dueToday === 1 ? '' : 's'} due today.`
              : 'Your personal agent is ready.'}
        </Text>

        {error ? (
          <View style={styles.errorWrap}>
            <FormError message={error} onDismiss={() => setError(null)} />
          </View>
        ) : null}

        {/* Agent card */}
        <GlassView style={styles.agentCard}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open agent chat"
            onPress={() => openChat()}
            style={({ pressed }) => [styles.agentRow, pressed && styles.pressed]}
          >
            <View style={styles.agentAvatar}>
              <Ionicons name="hardware-chip" size={22} color={colors.accent} />
            </View>
            <View style={styles.agentInfo}>
              <Text style={styles.agentName}>Master Agent</Text>
              <View style={styles.statusRow}>
                <View
                  style={[styles.statusDot, { backgroundColor: aiReady ? colors.success : colors.warning }]}
                />
                <Text accessibilityLiveRegion="polite" style={styles.statusText}>
                  {!isLoaded
                    ? 'Checking agent…'
                    : aiReady
                      ? 'AI configured · Personal Agent'
                      : 'Local mode · basic commands'}
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
          </Pressable>

          {isLoaded && !aiReady ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Connect an AI provider in settings"
              onPress={() => router.navigate('/settings')}
              style={({ pressed }) => [styles.connectCta, pressed && styles.pressed]}
            >
              <Ionicons name="key-outline" size={16} color={colors.accent} />
              <Text style={styles.connectText}>Add an API key to unlock full AI chat</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.accent} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Tell Orbit what you want to do"
              onPress={() => openChat()}
              style={({ pressed }) => [styles.promptField, pressed && styles.pressed]}
            >
              <Ionicons name="sparkles" size={16} color={colors.accent} />
              <Text style={styles.promptPlaceholder}>Tell Orbit what you want to do…</Text>
            </Pressable>
          )}
        </GlassView>

        {isLoaded && !monitoringEnabled ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Turn on Orbit monitoring"
            onPress={() => router.navigate('/settings/monitoring' as Href)}
            style={({ pressed }) => [styles.monitorCard, pressed && styles.pressed]}
          >
            <View style={styles.monitorIcon}>
              <Ionicons name="scan-outline" size={18} color={colors.accent} />
            </View>
            <View style={styles.monitorCopy}>
              <Text style={styles.monitorTitle}>Turn on Orbit monitoring</Text>
              <Text style={styles.monitorBody}>
                Get a local morning brief and quiet follow-up alerts for tasks and agent work.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />
          </Pressable>
        ) : null}

        {/* Quick actions: each one maps to something the agent really does */}
        <View style={styles.quickGrid}>
          <View style={styles.quickRow}>
            <QuickAction icon="add-circle-outline" label="Add task" onPress={() => openChat('Add task ')} />
            <QuickAction icon="alarm-outline" label="Remind me" onPress={() => openChat('Remind me to ')} />
          </View>
          <View style={styles.quickRow}>
            <QuickAction icon="list-outline" label="Pending" onPress={() => openChat("What's pending?")} />
            <QuickAction icon="checkbox-outline" label="All tasks" onPress={() => router.navigate('/tasks')} />
          </View>
        </View>

        {/* Overview */}
        <View style={styles.statsRow}>
          <StatCard value={stats?.openCount ?? 0} label="Open" color={colors.text} loading={!isLoaded} />
          <StatCard value={stats?.dueToday ?? 0} label="Due today" color={colors.accent} loading={!isLoaded} />
          <StatCard value={stats?.doneCount ?? 0} label="Done" color={colors.success} loading={!isLoaded} />
        </View>

        {/* Plugin dashboard widgets: only running plugins with granted ui.contribute reach here. */}
        {visibleWidgets.length > 0 ? (
          <View style={styles.pluginSection}>
            <View style={styles.sectionRow}>
              <Text accessibilityRole="header" style={styles.sectionLabel}>
                Plugin widgets
              </Text>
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
                  <Text style={styles.pluginWidgetTitle}>{widget.title}</Text>
                  <Text numberOfLines={3} style={styles.pluginWidgetBody}>
                    {widget.description}
                  </Text>
                  <Text numberOfLines={1} style={styles.pluginWidgetMeta}>
                    {widget.pluginName}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* Up next */}
        <View style={styles.sectionRow}>
          <Text accessibilityRole="header" style={styles.sectionLabel}>
            Up next
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View all tasks"
            onPress={() => router.navigate('/tasks')}
            hitSlop={12}
          >
            <Text style={styles.link}>View all</Text>
          </Pressable>
        </View>

        <View style={styles.list}>
          {!isLoaded ? (
            <>
              <Skeleton height={64} radius={radius.md} />
              <Skeleton height={64} radius={radius.md} />
              <Skeleton height={64} radius={radius.md} />
            </>
          ) : tasks.length > 0 ? (
            tasks.map((task) => <TaskItem key={task.id} task={task} onToggle={toggleTask} />)
          ) : (
            <GlassView style={styles.emptyCard}>
              <Ionicons name="checkmark-done-circle-outline" size={28} color={colors.success} />
              <View style={styles.emptyText}>
                <Text style={styles.emptyTitle}>You&apos;re all caught up</Text>
                <Text style={styles.emptySubtitle}>
                  No open tasks. Tap “Add task” above or ask the agent.
                </Text>
              </View>
            </GlassView>
          )}
        </View>

        <Text style={styles.footer}>
          Orbit v{APP_VERSION} · local-first
        </Text>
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
      flexGrow: 1,
      width: '100%',
      maxWidth: layout.contentMaxWidth,
      alignSelf: 'center',
      paddingHorizontal: spacing.lg,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    wordmark: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 24,
      fontWeight: '600',
      letterSpacing: -0.2,
    },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    avatarText: {
      color: colors.onInverse,
      fontSize: 16,
      fontWeight: '700',
    },
    greeting: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 32,
      fontWeight: '600',
      letterSpacing: -0.4,
      marginTop: spacing.lg,
    },
    subGreeting: {
      color: colors.textMuted,
      fontSize: 15,
      marginTop: 4,
      marginBottom: spacing.md,
    },
    errorWrap: {
      marginBottom: spacing.md,
    },
    agentCard: {
      padding: spacing.md,
      gap: spacing.md,
    },
    agentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 48,
    },
    connectCta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.accentSoft,
      borderRadius: radius.md,
      paddingHorizontal: 14,
      minHeight: 48,
    },
    connectText: {
      flex: 1,
      color: colors.accent,
      fontSize: 13,
      fontWeight: '600',
    },
    agentAvatar: {
      width: 44,
      height: 44,
      borderRadius: 14,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    agentInfo: {
      flex: 1,
      gap: 2,
    },
    agentName: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    statusText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '500',
    },
    promptField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      minHeight: 48,
    },
    promptPlaceholder: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 14,
    },
    monitorCard: {
      marginTop: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    monitorIcon: {
      width: 36,
      height: 36,
      borderRadius: radius.sm - 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accentSoft,
    },
    monitorCopy: {
      flex: 1,
      gap: 2,
    },
    monitorTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    monitorBody: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    quickGrid: {
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    quickRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    quickAction: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    quickActionIcon: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    quickActionLabel: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    sectionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
    },
    sectionLabel: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    link: {
      color: colors.accent,
      fontSize: 14,
      fontWeight: '600',
    },
    list: {
      gap: spacing.sm,
    },
    emptyCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
    },
    emptyText: {
      flex: 1,
      gap: 2,
    },
    emptyTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
    },
    emptySubtitle: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    statsRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    statCard: {
      flex: 1,
      paddingVertical: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 78,
    },
    statValue: {
      fontSize: 22,
      fontWeight: '700',
      letterSpacing: -0.4,
    },
    statLabel: {
      color: colors.textFaint,
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.4,
      marginTop: 2,
      textTransform: 'uppercase',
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
    footer: {
      color: colors.textFaint,
      fontSize: 12,
      textAlign: 'center',
      marginTop: spacing.xl,
    },
    pressed: {
      opacity: 0.8,
    },
  });
