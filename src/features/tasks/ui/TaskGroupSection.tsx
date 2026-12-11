import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import type { AgentTask } from '@/engine/agent-runtime/types';
import type { TaskGroup } from '@/engine/tasks/task-workspace';
import { spacing } from '@/shared/theme/theme';

import { AgentTaskRow } from './AgentTaskRow';

type Props = {
  group: TaskGroup;
  expanded: boolean;
  selectedTaskId: string | null;
  onToggle: () => void;
  onOpenTask: (task: AgentTask) => void;
  /** Wires the per-row checkbox where the screen owns an undo path. */
  onResolveTask?: (task: AgentTask) => void;
};

export function TaskGroupSection({
  group,
  expanded,
  selectedTaskId,
  onToggle,
  onOpenTask,
  onResolveTask,
}: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const visible = group.tasks.length > 0 && (!group.collapsible || expanded);
  const itemWord = group.count === 1 ? 'item' : 'items';

  return (
    <View style={styles.section}>
      <Pressable
        accessibilityRole={group.collapsible ? 'button' : undefined}
        accessibilityLabel={
          group.collapsible
            ? `${group.title}, ${group.count} ${itemWord}. ${expanded ? 'Collapse' : 'Expand'}`
            : undefined
        }
        accessibilityState={group.collapsible ? { expanded } : undefined}
        disabled={!group.collapsible}
        onPress={group.collapsible ? onToggle : undefined}
        style={({ pressed }) => [styles.header, group.collapsible && pressed && styles.pressed]}
      >
        <AppText variant="caption" tone="muted" accessibilityRole="header" style={styles.title}>
          {group.title}
        </AppText>
        <AppText variant="caption" tone="faint" style={styles.count}>
          {group.count}
        </AppText>
        {group.collapsible ? (
          <Ionicons
            name={expanded ? 'chevron-down' : 'chevron-forward'}
            size={16}
            color={colors.textFaint}
          />
        ) : null}
      </Pressable>

      {visible ? (
        <View style={styles.rows}>
          {group.tasks.map((task) => (
            <AgentTaskRow
              key={task.id}
              task={task}
              selected={task.id === selectedTaskId}
              onPress={() => onOpenTask(task)}
              onResolve={onResolveTask}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (_theme: AppTheme) =>
  StyleSheet.create({
    section: {
      gap: 0,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: 44,
      paddingHorizontal: spacing.xs,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
    },
    pressed: {
      opacity: 0.7,
    },
    title: {
      fontWeight: '600',
    },
    count: {
      fontWeight: '600',
    },
    rows: {
      gap: 0,
    },
  });
