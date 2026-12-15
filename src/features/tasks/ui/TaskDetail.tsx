import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import {
  AgentChatView,
  type TaskDetailAction,
  type TaskDetailHeaderInfo,
} from '@/features/chat';
import { useSession } from '@/platform/auth/context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { getAgentTask, updateAgentTaskStatus } from '@/engine/agent-runtime/task-manager';
import type { AgentTask } from '@/engine/agent-runtime/types';
import { MASTER_AGENT, getAgentIdentity, listDynamicAgents } from '@/engine/permissions/agents';
import type { AgentIdentity } from '@/engine/permissions/types';
import {
  TASK_GROUP_META,
  canUserCompleteTask,
  canUserReopenTask,
  groupForStatus,
  statusLabel,
} from '@/engine/tasks/task-workspace';
import { radius, spacing } from '@/shared/theme/theme';

type Props = {
  taskId: string;
  onBack?: () => void;
  embedded?: boolean;
  /** Lets the inline tablet list refresh after a user finalizes a task. */
  onTaskUpdated?: (task: AgentTask) => void;
};

export function TaskDetail({
  taskId,
  onBack,
  embedded = false,
  onTaskUpdated,
}: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const { user } = useSession();
  const [task, setTask] = useState<AgentTask | null>(null);
  const [agent, setAgent] = useState<AgentIdentity>(MASTER_AGENT);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!user) {
      return;
    }

    let active = true;

    void (async () => {
      try {
        const found = await getAgentTask(db, taskId);
        const owned = found && found.userId === user.id ? found : null;

        if (!active) {
          return;
        }

        setTask(owned);

        if (owned) {
          const dynamic = await listDynamicAgents(db, user.id);
          const resolved =
            getAgentIdentity(owned.subagentId ?? 'master') ??
            dynamic.find((item) => item.id === owned.subagentId) ??
            MASTER_AGENT;

          if (active) {
            setAgent(resolved);
          }
        }
      } catch {
        if (active) {
          setTask(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [db, taskId, user]);

  const setTaskStatus = useCallback(
    async (status: 'completed' | 'needs_review') => {
      if (!task || updating) {
        return;
      }

      setUpdating(true);

      try {
        const now = Date.now();

        await updateAgentTaskStatus(db, task.id, status, {
          phase: status === 'completed' ? 'done' : 'verify',
          finishedAt: status === 'completed' ? now : null,
          nextRunAt: null,
          leaseOwner: null,
          leaseUntil: null,
          ...(status === 'needs_review' ? { error: null } : {}),
        });

        const updated = await getAgentTask(db, task.id);

        if (!updated) {
          throw new Error('The task could not be read back.');
        }

        setTask(updated);
        onTaskUpdated?.(updated);
      } catch (updateError) {
        Alert.alert(
          'Could not update task',
          updateError instanceof Error
            ? updateError.message
            : 'Please try again.'
        );
      } finally {
        setUpdating(false);
      }
    },
    [db, onTaskUpdated, task, updating]
  );

  const detail = useMemo<TaskDetailHeaderInfo | null>(() => {
    if (!task) {
      return null;
    }

    const groupLabel = TASK_GROUP_META[groupForStatus(task.status)].title;
    const stateLabel = statusLabel(task.status);
    const actions: TaskDetailAction[] = [];

    if (canUserCompleteTask(task.status)) {
      actions.push({
        id: 'complete',
        label: 'Mark complete',
        icon: 'checkmark-circle-outline',
        tone: 'success',
        disabled: updating,
        onPress: () => {
          void setTaskStatus('completed');
        },
      });
    }

    if (canUserReopenTask(task.status)) {
      actions.push({
        id: 'reopen',
        label: 'Reopen for review',
        icon: 'refresh-outline',
        disabled: updating,
        onPress: () => {
          void setTaskStatus('needs_review');
        },
      });
    }

    return {
      title: task.title,
      status: groupLabel === stateLabel ? groupLabel : `${groupLabel} · ${stateLabel}`,
      conversationId: task.conversationId,
      task,
      onBack,
      actions,
    };
  }, [onBack, setTaskStatus, task, updating]);

  if (loading) {
    return (
      <View accessibilityLiveRegion="polite" style={styles.centered}>
        <ActivityIndicator color={colors.accent} />
        <AppText style={styles.emptyText}>Loading task…</AppText>
      </View>
    );
  }

  if (!task || !detail) {
    return (
      <View style={styles.centered}>
        <Ionicons name="document-text-outline" size={28} color={colors.textFaint} />
        <AppText accessibilityRole="header" style={styles.emptyTitle}>
          Task not found
        </AppText>
        <AppText style={styles.emptyText}>
          This task is unavailable or belongs to a different account.
        </AppText>
        {!embedded ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to tasks"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          >
            <AppText style={styles.backText}>Back to tasks</AppText>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <AgentChatView
        agent={agent}
        agentId={agent.id}
        detail={detail}
        showAddMenu
      />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      padding: spacing.lg,
      backgroundColor: colors.background,
    },
    emptyTitle: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
    },
    emptyText: {
      color: colors.textMuted,
      fontSize: 13,
      textAlign: 'center',
    },
    backButton: {
      marginTop: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
    },
    pressed: {
      opacity: 0.72,
    },
    backText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
  });
