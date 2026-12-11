import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useBump } from '@/shared/hooks/useMotion';
import { formatDue, isPast } from '@/shared/utils/dates';
import type { Task } from '@/engine/tasks/tasks';
import { radius, spacing } from '@/shared/theme/theme';


type TaskItemProps = {
  task: Task;
  onToggle: (task: Task) => void;
  onLongPress?: (task: Task) => void;
};

export function TaskItem({ task, onToggle, onLongPress }: TaskItemProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const isDone = task.status === 'done';
  const when = task.remindAt ?? task.dueAt;
  const isOverdue = !isDone && isPast(when);
  const mounted = useRef(false);
  const { value: bumpScale, bump } = useBump();
  const [check] = useState(() => new Animated.Value(isDone ? 1 : 0));

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }

    if (!isDone) {
      check.setValue(0);
      return;
    }

    check.setValue(0);
    bump();
    Animated.spring(check, {
      toValue: 1,
      speed: 24,
      bounciness: 9,
      useNativeDriver: true,
    }).start();
  }, [bump, check, isDone]);

  const dueLabel = when ? formatDue(when) : null;
  const a11yLabel = [
    task.title,
    isDone ? 'completed' : null,
    dueLabel ? `${isOverdue ? 'overdue, ' : ''}due ${dueLabel}` : null,
    task.priority === 'high' ? 'high priority' : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={[styles.row, isOverdue && styles.rowOverdue]}>
      {/* One 44dp checkbox; the row itself is not a toggle. */}
      <Animated.View style={{ transform: [{ scale: bumpScale }] }}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isDone }}
          accessibilityLabel={`Mark ${task.title} ${isDone ? 'open' : 'done'}`}
          onPress={() => onToggle(task)}
          style={styles.checkTarget}
        >
          <View style={[styles.check, isDone && styles.checkDone]}>
            <Animated.View
              style={{
                opacity: check,
                transform: [
                  {
                    scale: check.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.4, 1],
                    }),
                  },
                ],
              }}
            >
              {isDone ? <Ionicons name="checkmark" size={15} color={colors.background} /> : null}
            </Animated.View>
          </View>
        </Pressable>
      </Animated.View>

      <Pressable
        accessible
        accessibilityLabel={a11yLabel}
        accessibilityHint={onLongPress ? 'Long press for more options' : undefined}
        accessibilityActions={onLongPress ? [{ name: 'delete', label: 'Delete task' }] : undefined}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'delete') {
            onLongPress?.(task);
          }
        }}
        onLongPress={onLongPress ? () => onLongPress(task) : undefined}
        delayLongPress={350}
        style={({ pressed }) => [styles.body, pressed && onLongPress ? styles.pressed : null]}
      >
        <AppText variant="body" style={[styles.title, isDone && styles.titleDone]} numberOfLines={2}>
          {task.title}
        </AppText>

        <View style={styles.metaRow}>
          {dueLabel ? (
            <View style={styles.meta}>
              <Ionicons
                name={task.remindAt ? 'notifications-outline' : 'time-outline'}
                size={13}
                color={isOverdue ? colors.danger : colors.textFaint}
              />
              <AppText
                variant="caption"
                tone="faint"
                style={[styles.metaText, isOverdue && styles.overdueText]}
              >
                {isOverdue ? `Overdue · ${dueLabel}` : dueLabel}
              </AppText>
            </View>
          ) : null}

          {task.priority === 'high' ? (
            <View style={styles.priority}>
              <AppText variant="overline" style={styles.priorityText}>
                HIGH
              </AppText>
            </View>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingVertical: spacing.sm + 4,
    paddingHorizontal: spacing.xs,
    minHeight: 56,
  },
  rowOverdue: {
    borderLeftWidth: 3,
    borderLeftColor: colors.danger,
  },
  pressed: {
    opacity: 0.7,
  },
  checkTarget: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: colors.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDone: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  body: {
    flex: 1,
    gap: 5,
    paddingVertical: 2,
  },
  title: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  titleDone: {
    color: colors.textFaint,
    textDecorationLine: 'line-through',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    color: colors.textFaint,
    fontSize: 12,
    lineHeight: 16,
  },
  overdueText: {
    color: colors.danger,
  },
  priority: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  priorityText: {
    color: colors.danger,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  });
