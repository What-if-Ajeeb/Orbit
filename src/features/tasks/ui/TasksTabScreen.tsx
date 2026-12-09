import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Brand } from '@/shared/ui/Brand';
import { EmptyState } from '@/shared/ui/EmptyState';
import { FormError } from '@/shared/ui/FormError';
import { GlassBackdrop } from '@/shared/ui/GlassBackdrop';
import { SidebarButton , useBottomContentInset } from '@/features/navigation';
import { Skeleton } from '@/shared/ui/Skeleton';

import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useEntrance } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import type { AgentTask } from '@/engine/agent-runtime/types';
import {
  listAgentTaskAttemptTaskIds,
  listAgentTasks,
} from '@/engine/agent-runtime/task-manager';
import { parseTaskText } from '@/shared/utils/dates';
import { haptic } from '@/platform/haptics/haptics';
import { animateNextLayout } from '@/shared/utils/layout-animation';
import {
  completeTask,
  createTask,
  deleteTask,
  listTasks,
  reopenTask,
  type Task,
} from '@/engine/tasks/tasks';
import {
  TASK_SORT_MODES,
  buildTaskGroups,
  filterPersonalTasks,
  getTaskWorkspaceState,
  isTaskWorkspaceTab,
  isUserVisibleTask,
  updateTaskWorkspaceState,
  type TaskGroup,
  type TaskGroupId,
  type TaskSortMode,
  type TaskWorkspaceTab,
} from '@/engine/tasks/task-workspace';
import { fonts, radius, spacing } from '@/shared/theme/theme';
import { TaskItem } from './TaskItem';
import { TaskDetail } from './TaskDetail';
import { TaskGroupSection } from './TaskGroupSection';
import { TaskPulse } from './TaskPulse';
import { TaskWorkspaceControls } from './TaskWorkspaceControls';

type PersonalSection = {
  title: string;
  data: Task[];
  collapsible?: boolean;
};

type AgentSection = TaskGroup & { data: AgentTask[] };

/** Urgency order for the active list: needs input first, resolved last. */
const URGENT_GROUP_ORDER: readonly TaskGroupId[] = [
  'needs-input',
  'ready-for-review',
  'working',
  'resolved',
];

function TabScaffold({ children }: { children: ReactNode }) {
  const entrance = useEntrance({ offsetY: 6, duration: 180 });

  return <Animated.View style={[{ flex: 1 }, entrance]}>{children}</Animated.View>;
}

export default function TasksScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomContentInset();
  const router = useRouter();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const { layout } = useTabletLayout();

  const [initial] = useState(() => getTaskWorkspaceState());
  const [tabState, setTabState] = useState<TaskWorkspaceTab>(initial.tab);
  const [sort, setSort] = useState<TaskSortMode>(initial.sort);
  const [query, setQuery] = useState(initial.query);
  const [searchOpen, setSearchOpen] = useState(initial.query.length > 0);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(initial.selectedTaskId);
  const [agentTasks, setAgentTasks] = useState<AgentTask[]>([]);
  const [personalTasks, setPersonalTasks] = useState<Task[]>([]);
  const [newTaskText, setNewTaskText] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undoTask, setUndoTask] = useState<Task | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab: TaskWorkspaceTab = isTaskWorkspaceTab(params.tab) ? params.tab : tabState;

  const activeListRef = useRef<SectionList<AgentTask, AgentSection>>(null);
  const upNextListRef = useRef<SectionList<Task, PersonalSection>>(null);
  const resolvedListRef = useRef<ScrollViewInstance>(null);
  const addInputRef = useRef<TextInputInstance | null>(null);
  const reducedMotion = useReducedMotion();

  const showSplit = layout.isTablet || (Platform.OS === 'web' && layout.width >= 900);

  const load = useCallback(
    async (showSpinner = false) => {
      if (!user) {
        return;
      }

      if (showSpinner) {
        setIsRefreshing(true);
      }

      try {
        const [agent, personal, attemptTaskIds] = await Promise.all([
          listAgentTasks(db, user.id, 200),
          listTasks(db, user.id, { status: 'all', limit: 100 }),
          listAgentTaskAttemptTaskIds(db, user.id),
        ]);

        setAgentTasks(
          agent.filter((task) =>
            isUserVisibleTask(task, { hasAttempts: attemptTaskIds.has(task.id) })
          )
        );
        setPersonalTasks(personal);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load tasks.');
      } finally {
        setIsLoaded(true);

        if (showSpinner) {
          setIsRefreshing(false);
        }
      }
    },
    [db, user]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  useEffect(() => {
    updateTaskWorkspaceState({ tab, sort, query, selectedTaskId });
  }, [query, selectedTaskId, sort, tab]);

  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      const offset = getTaskWorkspaceState().scroll[tab];
      const frame = requestAnimationFrame(() => {
        if (tab === 'pulse') return;

        if (tab === 'resolved') {
          resolvedListRef.current?.scrollTo({ y: offset, animated: false });
          return;
        }

        const list = tab === 'active' ? activeListRef.current : upNextListRef.current;
        list?.getScrollResponder()?.scrollTo({ y: offset, animated: false });
      });

      return () => cancelAnimationFrame(frame);
    }, [tab])
  );

  const groups = useMemo(
    () => buildTaskGroups(agentTasks, { query, sort }),
    [agentTasks, query, sort]
  );

  const activeSections = useMemo<AgentSection[]>(
    () =>
      groups
        .filter((group) => group.id !== 'resolved' && group.count > 0)
        .sort((a, b) => URGENT_GROUP_ORDER.indexOf(a.id) - URGENT_GROUP_ORDER.indexOf(b.id))
        .map((group) => ({ ...group, data: group.tasks })),
    [groups]
  );

  const resolvedAgentGroup = useMemo(
    () => groups.find((group) => group.id === 'resolved') ?? null,
    [groups]
  );

  const upNextTasks = useMemo(
    () =>
      filterPersonalTasks(
        personalTasks.filter((task) => task.status === 'open'),
        query,
        sort
      ),
    [personalTasks, query, sort]
  );

  const resolvedPersonalTasks = useMemo(
    () =>
      filterPersonalTasks(
        personalTasks.filter((task) => task.status === 'done'),
        query,
        sort
      ),
    [personalTasks, query, sort]
  );

  const upNextSections = useMemo<PersonalSection[]>(
    () => [{ title: 'Up next', data: upNextTasks }],
    [upNextTasks]
  );

  const activeCount = groups
    .filter((group) => group.id !== 'resolved')
    .reduce((total, group) => total + group.count, 0);
  const resolvedAgentCount = resolvedAgentGroup?.count ?? 0;
  const openPersonalCount = personalTasks.filter((task) => task.status === 'open').length;
  const donePersonalCount = personalTasks.filter((task) => task.status === 'done').length;
  const needsInputCount = groups.find((group) => group.id === 'needs-input')?.count ?? 0;

  if (!user) {
    return null;
  }

  const activeUser = user;

  function selectTab(next: TaskWorkspaceTab) {
    setTabState(next);
    updateTaskWorkspaceState({ tab: next });
    if (isTaskWorkspaceTab(params.tab)) {
      router.setParams({ tab: '' });
    }
  }

  function startNewTask() {
    if (tab !== 'up-next') {
      selectTab('up-next');
    }

    requestAnimationFrame(() => addInputRef.current?.focus());
  }

  function cycleSort() {
    const index = TASK_SORT_MODES.indexOf(sort);
    const next = TASK_SORT_MODES[(index + 1) % TASK_SORT_MODES.length] ?? 'recent';
    setSort(next);
    updateTaskWorkspaceState({ sort: next });
  }

  function toggleSearch() {
    const next = !searchOpen;
    setSearchOpen(next);

    if (!next) {
      setQuery('');
      updateTaskWorkspaceState({ query: '' });
    }
  }

  function handleScroll(y: number) {
    if (tab === 'pulse') return;
    updateTaskWorkspaceState({ scroll: { [tab]: y } });
  }

  function openTask(task: AgentTask) {
    setSelectedTaskId(task.id);
    updateTaskWorkspaceState({ selectedTaskId: task.id });

    if (!showSplit) {
      router.push({ pathname: '/task/[id]', params: { id: task.id } } as Href);
    }
  }

  async function addTask() {
    const raw = newTaskText.trim();

    if (!raw || isAdding) {
      return;
    }

    setIsAdding(true);
    setError(null);

    try {
      const parsed = parseTaskText(raw);
      await createTask(db, activeUser.id, {
        title: parsed.title || raw,
        dueAt: parsed.dueAt,
      });

      setNewTaskText('');
      haptic('success');

      if (!reducedMotion) {
        animateNextLayout();
      }

      await load();
    } catch (addError) {
      setError(addError instanceof Error ? addError.message : 'Could not add the task.');
    } finally {
      setIsAdding(false);
    }
  }

  async function toggleTask(task: Task) {
    try {
      const wasDone = task.status === 'done';

      if (wasDone) {
        await reopenTask(db, activeUser.id, task.id);
      } else {
        await completeTask(db, activeUser.id, task.id);
      }

      haptic(wasDone ? 'light' : 'success');

      if (wasDone) {
        clearUndo();
      } else {
        showUndo(task);
      }

      if (!reducedMotion) {
        animateNextLayout();
      }

      await load();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'Could not update the task.');
    }
  }

  function clearUndo() {
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }

    setUndoTask(null);
  }

  function showUndo(task: Task) {
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
    }

    setUndoTask(task);
    undoTimer.current = setTimeout(() => {
      undoTimer.current = null;
      setUndoTask(null);
    }, 5_000);
  }

  async function undoResolve() {
    const task = undoTask;
    clearUndo();

    if (!task) {
      return;
    }

    try {
      await reopenTask(db, activeUser.id, task.id);
      haptic('light');
      await load();
    } catch (undoError) {
      setError(undoError instanceof Error ? undoError.message : 'Could not undo.');
    }
  }

  function confirmDelete(task: Task) {
    Alert.alert('Delete task?', task.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              if (!reducedMotion) {
                animateNextLayout();
              }

              await deleteTask(db, activeUser.id, task.id);
              haptic('warning');
              await load();
            } catch (deleteError) {
              setError(deleteError instanceof Error ? deleteError.message : 'Could not delete the task.');
            }
          })();
        },
      },
    ]);
  }

  const refreshControl = (
    <RefreshControl
      refreshing={isRefreshing}
      onRefresh={() => {
        void load(true);
      }}
      tintColor={colors.accent}
      colors={[colors.accent]}
      progressBackgroundColor={colors.surface}
    />
  );

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
      <View style={styles.headerRow}>
        <SidebarButton onPress={openSidebar} />

        <View style={styles.brand}>
          <Brand size={26} />
          <Text accessibilityRole="header" style={styles.brandName}>
            ORBIT
          </Text>
          <Text style={styles.brandCaption}>TASK WORKSPACE</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Needs input, ${needsInputCount} ${
            needsInputCount === 1 ? 'item' : 'items'
          }. Open approvals`}
          hitSlop={6}
          onPress={() => router.navigate('/approvals' as Href)}
          style={({ pressed }) => [styles.bell, pressed && styles.pressed]}
        >
          <Ionicons name="notifications-outline" size={22} color={colors.text} />
          {needsInputCount > 0 ? (
            <View style={styles.bellBadge}>
              <Text style={styles.bellBadgeText}>
                {needsInputCount > 99 ? '99+' : needsInputCount}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      <TaskWorkspaceControls
        tab={tab}
        sort={sort}
        query={query}
        searchOpen={searchOpen}
        onSelectTab={selectTab}
        onCycleSort={cycleSort}
        onToggleSearch={toggleSearch}
        onQueryChange={(value) => {
          setQuery(value);
          updateTaskWorkspaceState({ query: value });
        }}
      />

      <Text accessibilityLiveRegion="polite" style={styles.summary}>
        {tab === 'active'
          ? `${activeCount} active · ${resolvedAgentCount} resolved`
          : tab === 'up-next'
            ? `${openPersonalCount} open ${openPersonalCount === 1 ? 'task' : 'tasks'}`
            : tab === 'pulse'
              ? 'Proactive monitoring and your morning brief'
              : `${resolvedAgentCount + donePersonalCount} resolved`}
      </Text>

      {error ? (
        <View style={styles.errorWrap}>
          <FormError
            message={error}
            action={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry loading tasks"
                hitSlop={8}
                onPress={() => {
                  setError(null);
                  void load(true);
                }}
              >
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            }
            onDismiss={() => setError(null)}
          />
        </View>
      ) : null}

      {tab === 'up-next' ? (
        <View style={styles.addRow}>
          <TextInput
            ref={addInputRef}
            value={newTaskText}
            onChangeText={setNewTaskText}
            placeholder="Add task — try “pay bill tomorrow 5pm”"
            accessibilityLabel="New task"
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.accent}
            style={styles.addInput}
            returnKeyType="done"
            onSubmitEditing={() => {
              void addTask();
            }}
            maxLength={300}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add task"
            disabled={isAdding || newTaskText.trim().length === 0}
            onPress={() => {
              void addTask();
            }}
            style={({ pressed }) => [
              styles.addButton,
              (isAdding || newTaskText.trim().length === 0) && styles.addDisabled,
              pressed && styles.pressed,
            ]}
          >
            {isAdding ? (
              <ActivityIndicator size="small" color={colors.onInverse} />
            ) : (
              <Ionicons name="add" size={22} color={colors.onInverse} />
            )}
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  const listContentStyle = [styles.listContent, { paddingBottom: bottomInset + 88 }];

  const activeList = (
    <SectionList
      ref={activeListRef}
      sections={activeSections}
      keyExtractor={(item) => item.id}
      contentContainerStyle={listContentStyle}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
      onScroll={(event) => handleScroll(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={100}
      renderSectionHeader={({ section }) => (
        <TaskGroupSection
          group={section}
          expanded
          selectedTaskId={showSplit ? selectedTaskId : null}
          onToggle={() => undefined}
          onOpenTask={openTask}
        />
      )}
      renderItem={() => null}
      ListEmptyComponent={
        !isLoaded ? (
          <View style={styles.skeletonList}>
            <Skeleton height={64} radius={radius.md} />
            <Skeleton height={64} radius={radius.md} />
            <Skeleton height={64} radius={radius.md} />
          </View>
        ) : (
          <EmptyState
            icon="checkmark-done-circle-outline"
            title="Nothing needs you right now"
            message={
              query
                ? 'No agent tasks match your search.'
                : 'Agent work will appear here as Orbit runs tasks.'
            }
            actionLabel={query ? undefined : 'Ask Orbit'}
            onAction={query ? undefined : () => router.navigate('/chat')}
          />
        )
      }
    />
  );

  const upNextList = (
    <SectionList
      ref={upNextListRef}
      sections={upNextSections}
      keyExtractor={(item) => String(item.id)}
      contentContainerStyle={listContentStyle}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
      onScroll={(event) => handleScroll(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={100}
      renderSectionHeader={({ section }) => (
        <Text accessibilityRole="header" style={[styles.sectionTitle, styles.sectionHeaderSpacing]}>
          {section.title}
        </Text>
      )}
      renderItem={({ item }) => (
        <TaskItem task={item} onToggle={toggleTask} onLongPress={confirmDelete} />
      )}
      ListEmptyComponent={
        !isLoaded ? (
          <View style={styles.skeletonList}>
            <Skeleton height={64} radius={radius.md} />
            <Skeleton height={64} radius={radius.md} />
          </View>
        ) : (
          <EmptyState
            icon="checkmark-done-circle-outline"
            title={query ? 'No matching tasks' : 'All clear'}
            message={
              query
                ? 'Try a different search.'
                : 'Add a task, or ask Orbit to create one.'
            }
            actionLabel={query ? undefined : 'Add a task'}
            onAction={
              query
                ? undefined
                : () => {
                    addInputRef.current?.focus();
                  }
            }
          />
        )
      }
      ListFooterComponent={
        upNextTasks.length > 0 ? (
          <Text style={styles.footerHint}>Long-press a task to delete it.</Text>
        ) : undefined
      }
    />
  );

  const resolvedVisibleCount =
    (resolvedAgentGroup?.tasks.length ?? 0) + resolvedPersonalTasks.length;

  const resolvedList = (
    <ScrollView
      ref={resolvedListRef}
      contentContainerStyle={listContentStyle}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={refreshControl}
      onScroll={(event) => handleScroll(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={100}
    >
      {!isLoaded ? (
        <View style={styles.skeletonList}>
          <Skeleton height={64} radius={radius.md} />
          <Skeleton height={64} radius={radius.md} />
        </View>
      ) : (
        <>
          {resolvedAgentGroup && resolvedAgentGroup.tasks.length > 0 ? (
            <TaskGroupSection
              group={{ ...resolvedAgentGroup, collapsible: false }}
              expanded
              selectedTaskId={showSplit ? selectedTaskId : null}
              onToggle={() => undefined}
              onOpenTask={openTask}
            />
          ) : null}

          {resolvedPersonalTasks.length > 0 ? (
            <View style={styles.resolvedPersonal}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Personal
              </Text>
              {resolvedPersonalTasks.map((task) => (
                <TaskItem
                  key={task.id}
                  task={task}
                  onToggle={toggleTask}
                  onLongPress={confirmDelete}
                />
              ))}
            </View>
          ) : null}

          {resolvedVisibleCount === 0 ? (
            <EmptyState
              icon="checkmark-done-circle-outline"
              title={query ? 'No matching resolved tasks' : 'Nothing resolved yet'}
              message={
                query
                  ? 'Try a different search.'
                  : 'Finished personal and agent tasks will be kept here.'
              }
            />
          ) : null}
        </>
      )}
    </ScrollView>
  );

  const pulse = <TaskPulse db={db} userId={activeUser.id} bottomInset={bottomInset} />;

  const list =
    tab === 'active'
      ? activeList
      : tab === 'up-next'
        ? upNextList
        : tab === 'pulse'
          ? pulse
          : resolvedList;

  const overlays = (
    <>
      {tab === 'active' || tab === 'up-next' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a task"
          onPress={startNewTask}
          style={({ pressed }) => [
            styles.fab,
            { bottom: bottomInset + spacing.md },
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="add" size={26} color={colors.onInverse} />
        </Pressable>
      ) : null}

      {undoTask ? (
        <View
          accessibilityLiveRegion="polite"
          style={[styles.snackbar, { bottom: bottomInset + spacing.md + 72 }]}
        >
          <Text numberOfLines={1} style={styles.snackbarText}>
            Task resolved
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Undo resolving task"
            hitSlop={6}
            onPress={() => void undoResolve()}
            style={styles.snackbarActionButton}
          >
            <Text style={styles.snackbarAction}>Undo</Text>
          </Pressable>
        </View>
      ) : null}
    </>
  );

  if (showSplit && tab !== 'pulse') {
    return (
      <View style={styles.root}>
        <GlassBackdrop />
        <View style={styles.split}>
          <View style={styles.splitList}>
            {header}
            <TabScaffold key={tab}>{list}</TabScaffold>
          </View>
          <View style={styles.splitDetail}>
            {selectedTaskId ? (
              <TaskDetail
                key={selectedTaskId}
                taskId={selectedTaskId}
                embedded
                onTaskUpdated={() => {
                  void load();
                }}
                onBack={() => {
                  setSelectedTaskId(null);
                  updateTaskWorkspaceState({ selectedTaskId: null });
                }}
              />
            ) : (
              <View style={styles.detailPlaceholder}>
                <Ionicons name="document-text-outline" size={30} color={colors.textFaint} />
                <Text style={styles.detailPlaceholderTitle}>Select a task</Text>
                <Text style={styles.detailPlaceholderText}>
                  Its conversation and recorded output will appear here.
                </Text>
              </View>
            )}
          </View>
        </View>
        {overlays}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GlassBackdrop />
      {header}
      <TabScaffold key={tab}>{list}</TabScaffold>
      {overlays}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      backgroundColor: colors.background,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 44,
    },
    retryText: {
      color: colors.danger,
      fontWeight: '700',
      fontSize: 13,
    },
    fab: {
      position: 'absolute',
      right: spacing.md,
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.inverse,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    snackbar: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      minHeight: 48,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    snackbarText: {
      flex: 1,
      color: colors.text,
      fontSize: 14,
    },
    snackbarAction: {
      color: colors.accent,
      fontSize: 14,
      fontWeight: '700',
    },
    snackbarActionButton: {
      minWidth: 48,
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bell: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    bellBadge: {
      position: 'absolute',
      top: 5,
      right: 3,
      minWidth: 17,
      minHeight: 17,
      borderRadius: 9,
      paddingHorizontal: 4,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    bellBadgeText: {
      color: colors.onInverse,
      fontSize: 10,
      fontWeight: '700',
    },
    brand: {
      flex: 1,
      alignItems: 'center',
      gap: 1,
    },
    brandName: {
      color: colors.text,
      fontFamily: fonts.serif,
      fontSize: 16,
      fontWeight: '700',
      letterSpacing: 2.4,
    },
    brandCaption: {
      color: colors.textFaint,
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 1.3,
    },
    summary: {
      color: colors.textMuted,
      fontSize: 12,
    },
    errorWrap: {
      marginTop: 2,
    },
    addRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    addInput: {
      flex: 1,
      minHeight: 46,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      color: colors.text,
      fontSize: 14,
    },
    addButton: {
      width: 46,
      height: 46,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.inverse,
    },
    addDisabled: {
      opacity: 0.42,
    },
    pressed: {
      opacity: 0.7,
    },
    listContent: {
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    skeletonList: {
      gap: spacing.sm,
      paddingTop: spacing.sm,
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      letterSpacing: 0.4,
      textTransform: 'uppercase',
    },
    sectionHeaderSpacing: {
      paddingHorizontal: spacing.xs,
      paddingVertical: 8,
    },
    resolvedPersonal: {
      gap: 6,
    },
    footerHint: {
      color: colors.textFaint,
      fontSize: 11,
      textAlign: 'center',
      paddingVertical: spacing.md,
    },
    split: {
      flex: 1,
      flexDirection: 'row',
    },
    splitList: {
      width: '42%',
      maxWidth: 460,
      minWidth: 300,
    },
    splitDetail: {
      flex: 1,
      borderLeftWidth: StyleSheet.hairlineWidth,
      borderLeftColor: colors.border,
    },
    detailPlaceholder: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
      backgroundColor: colors.background,
    },
    detailPlaceholderTitle: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
    },
    detailPlaceholderText: {
      color: colors.textMuted,
      fontSize: 13,
      textAlign: 'center',
    },
  });
