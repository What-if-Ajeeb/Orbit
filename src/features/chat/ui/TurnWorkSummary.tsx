import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import type { ToolExecutionEvent } from '@/engine/chat/chat-store';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { spacing } from '@/shared/theme/theme';

import { ToolStatusList } from './ToolStatusList';

/**
 * One muted line of outcome. Nothing about the tools is shown by default; the
 * detailed list is one tap away for people who want it.
 * Recomputed from the event list, never persisted.
 */
export function summarizeWork(events: readonly ToolExecutionEvent[]): string {
  const skills = events.filter((event) => event.skill).length;
  const tools = events.length - skills;
  const steps =
    skills > 0
      ? [
          `${skills} skill${skills === 1 ? '' : 's'}`,
          tools > 0 ? `${tools} tool${tools === 1 ? '' : 's'}` : null,
        ]
          .filter(Boolean)
          .join(', ')
      : `${events.length} step${events.length === 1 ? '' : 's'}`;
  const timed = events.every(
    (event) =>
      typeof event.startedAt === 'number' &&
      (typeof event.endedAt === 'number' || typeof event.durationMs === 'number')
  );

  if (!timed || events.length === 0) {
    return steps;
  }

  const start = Math.min(...events.map((event) => event.startedAt));
  const end = Math.max(
    ...events.map((event) => event.endedAt ?? event.startedAt + (event.durationMs ?? 0))
  );
  const seconds = Math.max(0, Math.round((end - start) / 1000));

  return seconds > 0 ? `Worked for ${seconds}s, ${steps}` : steps;
}

export function TurnWorkSummary({ events }: { events: ToolExecutionEvent[] }) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);

  if (events.length === 0) {
    return null;
  }

  const label = summarizeWork(events);

  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${expanded ? 'Hide' : 'Show'} steps`}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        testID="turn-work-summary"
      >
        <Ionicons name="construct-outline" size={13} color={colors.textFaint} />
        <AppText style={styles.label}>{label}</AppText>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={13}
          color={colors.textFaint}
        />
      </Pressable>
      {expanded ? <ToolStatusList events={events} /> : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    wrap: {
      gap: spacing.xs,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 44,
      alignSelf: 'flex-start',
      paddingRight: spacing.sm,
    },
    label: {
      color: colors.textFaint,
      fontSize: 12,
      lineHeight: 16,
    },
    pressed: {
      opacity: 0.7,
    },
  });
