import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance, usePressScale, usePulse } from '@/shared/hooks/useMotion';
import type { AgentTask } from '@/engine/agent-runtime/types';
import { describeAgentTask, statusLabel, toneForStatus, type TaskTone } from '@/engine/tasks/task-workspace';
import { spacing } from '@/shared/theme/theme';

type Props = {
  task: AgentTask;
  selected?: boolean;
  /** Position within its group; used only to stagger the first entrance. */
  index?: number;
  onPress: () => void;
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

export function AgentTaskRow({ task, selected = false, index = 0, onPress }: Props) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const tone = toneForStatus(task.status);
  const label = statusLabel(task.status);
  const description = describeAgentTask(task);
  const entrance = useEntrance({
    delay: Math.min(index, 6) * 26,
    offsetY: 5,
    duration: 180,
  });
  const press = usePressScale(0.985);
  const pulse = usePulse(LIVE_STATUSES.has(task.status), 0.35, 1, 1100);

  return (
    <Animated.View style={entrance}>
      <Animated.View style={press.animatedStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${task.title}, ${label}. ${description}`}
          accessibilityState={{ selected }}
          onPress={onPress}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={({ pressed }) => [
            styles.row,
            selected && styles.rowSelected,
            pressed && styles.pressed,
          ]}
        >
          {/* Status is announced by the text line; the dot is decorative. */}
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

          <View style={styles.body}>
            <Text numberOfLines={1} style={styles.title}>
              {task.title}
            </Text>
            <Text numberOfLines={2} style={styles.statusLine}>
              <Text style={{ color: toneColor(colors, tone) }}>{label}</Text>
              {` · ${description}`}
            </Text>
          </View>
        </Pressable>
      </Animated.View>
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
    dotWrap: {
      // 22dp visual + hitSlop-free layout; the row itself is the touch target.
      paddingHorizontal: 2,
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
    },
    title: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
      lineHeight: 20,
    },
    statusLine: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
  });
