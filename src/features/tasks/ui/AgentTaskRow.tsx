import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance, usePressScale, usePulse } from '@/shared/hooks/useMotion';
import type { AgentTask } from '@/engine/agent-runtime/types';
import {
  canUserCompleteTask,
  describeAgentTask,
  statusLabel,
  toneForStatus,
  type TaskTone,
} from '@/engine/tasks/task-workspace';
import { spacing } from '@/shared/theme/theme';

type Props = {
  task: AgentTask;
  selected?: boolean;
  /** Position within its group; used only to stagger the first entrance. */
  index?: number;
  onPress: () => void;
  /**
   * Wires the checkbox for work that reached review. Omit it where the row is
   * read-only (the indicator then stays a dot).
   */
  onResolve?: (task: AgentTask) => void;
};

const LIVE_STATUSES = new Set(['running', 'awaiting_approval', 'needs_review']);

function toneColor(colors: AppTheme['colors'], tone: TaskTone): string {
  switch (tone) {
    case 'success':
      return colors.success;
    case 'warning':
      return colors.warning;
    case 'blue':
      return colors.blue;
    default:
      return colors.textMuted;
  }
}

export function AgentTaskRow({ task, selected = false, index = 0, onPress, onResolve }: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const tone = toneForStatus(task.status);
  const label = statusLabel(task.status);
  const description = describeAgentTask(task);
  const canResolve = onResolve != null && canUserCompleteTask(task.status);
  const entrance = useEntrance({
    delay: Math.min(index, 6) * 26,
    offsetY: 5,
    duration: 180,
  });
  const press = usePressScale(0.985);
  const pulse = usePulse(LIVE_STATUSES.has(task.status), 0.35, 1, 1100);

  return (
    <Animated.View style={entrance}>
      <View style={[styles.row, selected && styles.rowSelected]}>
        {canResolve ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: false }}
            accessibilityLabel={`Mark ${task.title} resolved`}
            accessibilityHint="Moves the task to resolved. You can undo it."
            onPress={() => onResolve?.(task)}
            style={({ pressed }) => [styles.checkbox, pressed && styles.pressed]}
          >
            <View style={[styles.checkboxBox, { borderColor: toneColor(colors, tone) }]} />
          </Pressable>
        ) : (
          // Status is announced by the text line; the dot is decorative.
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.dotWrap}
          >
            <View style={[styles.dot, { borderColor: toneColor(colors, tone) }]}>
              <Animated.View
                style={[
                  styles.dotFill,
                  { backgroundColor: toneColor(colors, tone), opacity: pulse },
                ]}
              />
            </View>
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${task.title}, ${label}. ${description}`}
          accessibilityState={{ selected }}
          onPress={onPress}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={({ pressed }) => [styles.body, pressed && styles.pressed]}
        >
          <AppText numberOfLines={1} variant="body" style={styles.title}>
            {task.title}
          </AppText>
          <AppText numberOfLines={2} variant="caption" tone="muted" style={styles.statusLine}>
            <AppText variant="caption" style={{ color: toneColor(colors, tone) }}>
              {label}
            </AppText>
            {` - ${description}`}
          </AppText>
        </Pressable>
      </View>
    </Animated.View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 56,
      paddingVertical: spacing.sm + 2,
      paddingHorizontal: spacing.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    rowSelected: {
      borderLeftWidth: 3,
      borderLeftColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    pressed: {
      opacity: 0.72,
    },
    checkbox: {
      // One clear 44dp touch target around a 22dp box.
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxBox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 1.5,
      backgroundColor: colors.surface,
    },
    dotWrap: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dot: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dotFill: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    body: {
      flex: 1,
      gap: 3,
      paddingVertical: 2,
    },
    title: {
      color: colors.text,
      fontWeight: '600',
    },
    statusLine: {
      color: colors.textMuted,
    },
  });
