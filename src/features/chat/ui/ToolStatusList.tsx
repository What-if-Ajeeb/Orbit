import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import type { ToolExecutionEvent } from '@/engine/chat/chat';
import { layout, radius, spacing } from '@/shared/theme/theme';

import { SkillRunRow } from './SkillRunRow';

type ToolStatusListProps = {
  events: ToolExecutionEvent[];
};

const ICONS: Record<ToolExecutionEvent['status'], keyof typeof Ionicons.glyphMap> = {
  running: 'time-outline',
  success: 'checkmark-circle-outline',
  error: 'alert-circle-outline',
  denied: 'shield-outline',
};

/** Keeps tool chatter to one row until the user asks for details. */
export function ToolStatusList({ events }: ToolStatusListProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);

  if (events.length === 0) {
    return null;
  }

  const skills = events.filter((event) => event.skill);
  const tools = events.filter((event) => !event.skill);
  const parts = [
    skills.length ? `${skills.length} skill${skills.length === 1 ? '' : 's'}` : null,
    tools.length ? `${tools.length} tool${tools.length === 1 ? '' : 's'}` : null,
  ].filter(Boolean);
  const label = `Used ${parts.join(' and ')}`;

  return (
    <View style={styles.container}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={expanded ? `Hide ${label} details` : `Show ${label} details`}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => [styles.summary, pressed && styles.pressed]}
      >
        <Ionicons
          name={skills.length > 0 && tools.length === 0 ? 'sparkles-outline' : 'construct-outline'}
          size={15}
          color={colors.textMuted}
        />
        <AppText style={styles.summaryText}>{label}</AppText>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={14}
          color={colors.textFaint}
        />
      </Pressable>

      {expanded ? (
        <View style={styles.list} accessibilityLiveRegion="polite">
          {skills.map((event) => (
            <SkillRunRow event={event} key={event.id} />
          ))}

          {tools.map((event) => {
            const iconColor =
              event.status === 'success'
                ? colors.success
                : event.status === 'running'
                  ? colors.accent
                  : colors.danger;

            return (
              <View key={event.id} style={styles.row}>
                <Ionicons name={ICONS[event.status]} size={16} color={iconColor} />
                <View style={styles.copy}>
                  <AppText style={styles.title} numberOfLines={2}>
                    {event.summary}
                  </AppText>
                  {event.detail ? (
                    <AppText style={styles.detail} numberOfLines={2}>
                      {event.detail}
                    </AppText>
                  ) : null}
                </View>
                {typeof event.durationMs === 'number' ? (
                  <AppText style={styles.duration}>{(event.durationMs / 1000).toFixed(1)}s</AppText>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      alignSelf: 'flex-start',
      gap: spacing.xs,
      marginTop: spacing.xs,
      maxWidth: '100%',
    },
    summary: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.pill,
      flexDirection: 'row',
      gap: 6,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.md,
    },
    summaryText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    list: {
      gap: spacing.xs,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceAlt,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    copy: {
      flex: 1,
      gap: 2,
    },
    title: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    detail: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 16,
    },
    duration: {
      color: colors.textFaint,
      fontSize: 11,
    },
    pressed: {
      opacity: 0.75,
    },
  });
