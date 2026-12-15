import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ScreenHeader } from '@/shared/ui/ScreenHeader';
import { SidebarButton } from '@/features/navigation';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import {
  CALENDAR_DAY_MS,
  formatCalendarEventWhen,
  searchCalendarEvents,
  type CalendarEvent,
} from '@/engine/calendar/calendar';
import { radius, spacing } from '@/shared/theme/theme';

const WINDOW_PAST_MS = CALENDAR_DAY_MS;
const WINDOW_FUTURE_MS = 120 * CALENDAR_DAY_MS;

function formatDay(event: CalendarEvent): string {
  if (event.allDay) {
    const dateKey = new Date(event.startAt).toISOString().slice(0, 10);
    return new Intl.DateTimeFormat(undefined, {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${dateKey}T12:00:00.000Z`));
  }

  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: event.timezone,
  }).format(new Date(event.startAt));
}

function formatEventTime(event: CalendarEvent): string {
  if (event.allDay) {
    return 'All day';
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: event.timezone,
  }).format(new Date(event.startAt));
}

export default function CalendarScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const params = useLocalSearchParams<{ eventId?: string }>();
  const highlightId = typeof params.eventId === 'string' ? params.eventId : null;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!user) {
        return;
      }

      if (mode === 'refresh') {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const now = Date.now();
        const result = await searchCalendarEvents(db, user.id, {
          from: now - WINDOW_PAST_MS,
          to: now + WINDOW_FUTURE_MS,
          limit: 50,
        });
        setEvents(result.events);
      } catch (loadError) {
        setError(
          loadError instanceof Error ? loadError.message : 'Could not load your calendar.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [db, user]
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + spacing.md, paddingBottom: spacing.xl },
        ]}
        refreshControl={
          <RefreshControl
            colors={[colors.accent]}
            onRefresh={() => void load('refresh')}
            refreshing={refreshing}
            tintColor={colors.accent}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          eyebrow="CALENDAR"
          left={<SidebarButton onPress={openSidebar} />}
          subtitle="Meetings and events created with Orbit."
          title="Your calendar"
        />

        {loading ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} />
            <AppText style={styles.loadingText}>Loading your calendar…</AppText>
          </View>
        ) : null}

        {error ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
            <AppText style={styles.errorText}>{error}</AppText>
          </View>
        ) : null}

        {!loading && !error && events.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="calendar-outline" size={24} color={colors.accent} />
            </View>
            <AppText style={styles.emptyTitle}>No upcoming events</AppText>
            <AppText style={styles.emptyCopy}>
              Ask Orbit to add a meeting and it will appear here after you confirm it.
            </AppText>
          </View>
        ) : null}

        {events.map((event, index) => {
          const previous = events[index - 1];
          const showDay = !previous || formatDay(previous) !== formatDay(event);
          const highlighted = highlightId === event.id;

          return (
            <View key={`${event.id}-${event.startAt}`} style={styles.group}>
              {showDay ? <AppText style={styles.dayLabel}>{formatDay(event)}</AppText> : null}
              <View style={[styles.eventCard, highlighted && styles.eventCardHighlighted]}>
                <View style={styles.eventTime}>
                  <AppText style={styles.eventTimeText}>{formatEventTime(event)}</AppText>
                </View>
                <View style={styles.eventCopy}>
                  <View style={styles.eventTitleRow}>
                    <AppText style={styles.eventTitle}>{event.title}</AppText>
                    {highlighted ? (
                      <View style={styles.newBadge}>
                        <AppText style={styles.newBadgeText}>JUST ADDED</AppText>
                      </View>
                    ) : null}
                  </View>
                  <AppText style={styles.eventWhen}>
                    {formatCalendarEventWhen(event)}
                    {event.rrule ? ' · repeats' : ''}
                  </AppText>
                  {event.location ? (
                    <View style={styles.metaRow}>
                      <Ionicons name="location-outline" size={13} color={colors.textMuted} />
                      <AppText numberOfLines={1} style={styles.metaText}>
                        {event.location}
                      </AppText>
                    </View>
                  ) : null}
                  {event.notes ? (
                    <AppText numberOfLines={3} style={styles.eventNotes}>
                      {event.notes}
                    </AppText>
                  ) : null}
                </View>
              </View>
            </View>
          );
        })}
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
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    loading: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.lg,
    },
    loadingText: {
      color: colors.textMuted,
      fontSize: 13,
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      borderRadius: radius.sm,
      backgroundColor: colors.dangerSoft,
      padding: spacing.sm,
    },
    errorText: {
      flex: 1,
      color: colors.danger,
      fontSize: 13,
      lineHeight: 18,
    },
    empty: {
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.xl,
    },
    emptyIcon: {
      width: 52,
      height: 52,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 26,
      backgroundColor: colors.accentSoft,
      marginBottom: spacing.xs,
    },
    emptyTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    emptyCopy: {
      maxWidth: 280,
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
      textAlign: 'center',
    },
    group: {
      gap: spacing.xs,
    },
    dayLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1,
      textTransform: 'uppercase',
      paddingTop: spacing.xs,
    },
    eventCard: {
      flexDirection: 'row',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      padding: spacing.md,
    },
    eventCardHighlighted: {
      borderColor: colors.accent,
      backgroundColor: colors.surface,
    },
    eventTime: {
      width: 62,
      paddingTop: 1,
    },
    eventTimeText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    eventCopy: {
      flex: 1,
      gap: 3,
    },
    eventTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    eventTitle: {
      flexShrink: 1,
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 20,
    },
    newBadge: {
      borderRadius: radius.pill,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    newBadgeText: {
      color: colors.accent,
      fontSize: 8,
      fontWeight: '800',
      letterSpacing: 0.8,
    },
    eventWhen: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    metaText: {
      flex: 1,
      color: colors.textMuted,
      fontSize: 12,
    },
    eventNotes: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 17,
    },
  });
