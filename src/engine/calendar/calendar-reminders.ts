import type { SQLiteDatabase } from 'expo-sqlite';

import {
  CALENDAR_DAY_MS,
  CALENDAR_MAX_OCCURRENCES,
  expandCalendarOccurrences,
  listCalendarEventsWithReminders,
  utcStartToDateKey,
  zonedDateTimeToUtcMs,
  type CalendarEvent,
  type CalendarOccurrence,
  type CalendarOccurrenceExpansion,
} from '@/engine/calendar/calendar';
import { runInTransaction } from '@/platform/database/db-transaction';

const MINUTE_MS = 60 * 1000;
const MIN_LEAD_MS = 30 * 1000;
// Covers the largest supported interval (1000 years) while the occurrence cap
// keeps normal series cheap.
const HORIZON_MS = 1_200 * 366 * CALENDAR_DAY_MS;

type ReminderSyncOptions = {
  /** True only when the user just added or changed a reminder. */
  requestPermission?: boolean;
  now?: number;
};

function reminderStart(event: CalendarEvent, occurrence: CalendarOccurrence): number {
  if (!event.allDay) {
    return occurrence.startAt;
  }

  // All-day dates are stored at UTC midnight but represent a local date. A
  // reminder should be relative to local midnight, not UTC midnight.
  const [year, month, day] = utcStartToDateKey(occurrence.startAt)
    .split('-')
    .map(Number);
  const localStart = zonedDateTimeToUtcMs(
    year!,
    month!,
    day!,
    0,
    0,
    0,
    event.timezone
  );

  return Number.isFinite(localStart) ? localStart : occurrence.startAt;
}

function nextReminderAt(event: CalendarEvent, now: number): number | null {
  if (event.remindMinutes === null) {
    return null;
  }

  const offset = event.remindMinutes * MINUTE_MS;
  let expansion: CalendarOccurrenceExpansion;

  try {
    expansion = expandCalendarOccurrences(event, {
      from: now,
      to: now + HORIZON_MS,
      max: CALENDAR_MAX_OCCURRENCES,
    });
  } catch {
    // A malformed legacy recurrence must not break reminders for other events.
    return null;
  }

  for (const occurrence of expansion.occurrences) {
    const at = reminderStart(event, occurrence) - offset;

    if (at > now + MIN_LEAD_MS) {
      return at;
    }
  }

  return null;
}

async function updateNotificationId(
  db: SQLiteDatabase,
  userId: number,
  eventId: string,
  notificationId: string | null
): Promise<void> {
  await runInTransaction(db, async () => {
    await db.runAsync(
      'UPDATE calendar_events SET notification_id = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      notificationId,
      Date.now(),
      eventId,
      userId
    );
  });
}

/**
 * Reconciles one event's local reminder with the OS notification schedule.
 * Existing notifications are cancelled first so edits never leave a duplicate.
 * Permission is only requested when a reminder was just added or changed.
 */
export async function syncCalendarEventReminder(
  db: SQLiteDatabase,
  userId: number,
  event: CalendarEvent,
  options: ReminderSyncOptions = {}
): Promise<CalendarEvent> {
  if (event.remindMinutes === null && !event.notificationId) {
    return event;
  }

  const now = options.now ?? Date.now();
  const at = nextReminderAt(event, now);

  if (at === null && !event.notificationId) {
    return event;
  }

  const notifications = await import('@/lib/notifications');

  if (event.notificationId) {
    await notifications.cancelCalendarReminder(event.notificationId);
  }

  let notificationId: string | null = null;

  if (at !== null) {
    let allowed = true;

    if (options.requestPermission) {
      allowed = await notifications.requestNotificationPermission();
    }

    if (allowed) {
      notificationId = await notifications.scheduleCalendarReminder(event, at);
    }
  }

  if (notificationId !== event.notificationId) {
    await updateNotificationId(db, userId, event.id, notificationId);
  }

  return { ...event, notificationId };
}

export async function cancelCalendarEventReminder(
  notificationId: string | null
): Promise<void> {
  if (!notificationId) {
    return;
  }

  const notifications = await import('@/lib/notifications');
  await notifications.cancelCalendarReminder(notificationId);
}

/**
 * Rebuilds missing schedules after launch or a return to the foreground
 * without prompting for permission. Recurring series schedule only their next
 * occurrence; later rebuilds advance the reminder.
 */
export async function rebuildCalendarReminders(
  db: SQLiteDatabase,
  userId: number,
  now = Date.now()
): Promise<void> {
  const events = await listCalendarEventsWithReminders(db, userId);

  if (events.length === 0) {
    return;
  }

  const notifications = await import('@/lib/notifications');
  const scheduled = await notifications.getScheduledReminderIds();

  for (const event of events) {
    const at = nextReminderAt(event, now);

    if (at === null) {
      if (event.notificationId) {
        await notifications.cancelCalendarReminder(event.notificationId);
        await updateNotificationId(db, userId, event.id, null);
      }
      continue;
    }

    if (event.notificationId && scheduled.has(event.notificationId)) {
      continue;
    }

    if (event.notificationId) {
      await notifications.cancelCalendarReminder(event.notificationId);
    }

    const notificationId = await notifications.scheduleCalendarReminder(event, at);

    if (notificationId !== event.notificationId) {
      await updateNotificationId(db, userId, event.id, notificationId);
    }
  }
}
