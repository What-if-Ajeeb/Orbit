import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';
import {
  CALENDAR_HOUR_MS,
  createCalendarEvent,
  dateKeyToUtcStart,
  getCalendarEvent,
  updateCalendarEvent,
} from '@/engine/calendar/calendar';
import {
  rebuildCalendarReminders,
  syncCalendarEventReminder,
} from '@/engine/calendar/calendar-reminders';

const mocks = vi.hoisted(() => ({
  requestNotificationPermission: vi.fn(async () => true),
  scheduleCalendarReminder: vi.fn(async () => 'notification-1' as string | null),
  cancelCalendarReminder: vi.fn(async () => undefined),
  getScheduledReminderIds: vi.fn(async () => new Set<string>()),
}));

vi.mock('@/lib/notifications', () => mocks);

type TestDb = ReturnType<typeof openTestDatabase>;

const USER_ID = 1;
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const NOW = Date.UTC(2026, 0, 10, 12, 0, 0);

async function seedUser(db: TestDb) {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
    USER_ID,
    Date.now()
  );
}

describe('calendar reminders', () => {
  let db: TestDb;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.requestNotificationPermission.mockResolvedValue(true);
    mocks.scheduleCalendarReminder.mockResolvedValue('notification-1');
    mocks.cancelCalendarReminder.mockResolvedValue(undefined);
    mocks.getScheduledReminderIds.mockResolvedValue(new Set<string>());

    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('leaves events without a reminder alone', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'No reminder',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
    });

    const synced = await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: NOW,
    });

    expect(synced.notificationId).toBeNull();
    expect(mocks.requestNotificationPermission).not.toHaveBeenCalled();
    expect(mocks.scheduleCalendarReminder).not.toHaveBeenCalled();
    expect(mocks.cancelCalendarReminder).not.toHaveBeenCalled();
  });

  it('requests permission when a reminder is added and persists the schedule id', async () => {
    const startAt = NOW + 2 * CALENDAR_HOUR_MS;
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt,
      remindMinutes: 30,
    });

    const synced = await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: NOW,
    });

    expect(mocks.requestNotificationPermission).toHaveBeenCalledTimes(1);
    expect(mocks.scheduleCalendarReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: event.id, title: 'Planning' }),
      startAt - 30 * MINUTE_MS
    );
    expect(synced.notificationId).toBe('notification-1');
    await expect(getCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      notificationId: 'notification-1',
    });
  });

  it('does not prompt when the device denies notifications', async () => {
    mocks.requestNotificationPermission.mockResolvedValueOnce(false);

    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
      remindMinutes: 30,
    });

    const synced = await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: NOW,
    });

    expect(mocks.scheduleCalendarReminder).not.toHaveBeenCalled();
    expect(synced.notificationId).toBeNull();
    await expect(getCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      notificationId: null,
    });
  });

  it('skips permission when the reminder time is already in the past', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Starting soon',
      startAt: NOW + 10 * MINUTE_MS,
      remindMinutes: 30,
    });

    const synced = await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: NOW,
    });

    expect(mocks.requestNotificationPermission).not.toHaveBeenCalled();
    expect(mocks.scheduleCalendarReminder).not.toHaveBeenCalled();
    expect(synced.notificationId).toBeNull();
  });

  it('schedules the next occurrence of a recurring series', async () => {
    const baseStart = NOW - 2 * DAY_MS;
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Weekly sync',
      startAt: baseStart,
      remindMinutes: 60,
      rrule: 'FREQ=WEEKLY;COUNT=4',
    });

    await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: NOW,
    });

    expect(mocks.scheduleCalendarReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: event.id }),
      baseStart + 7 * DAY_MS - 60 * MINUTE_MS
    );
  });

  it('schedules an all-day reminder from local midnight', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Holiday',
      startAt: dateKeyToUtcStart('2027-03-08'),
      endAt: dateKeyToUtcStart('2027-03-09'),
      allDay: true,
      timezone: 'America/New_York',
      remindMinutes: 60,
    });

    await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: Date.UTC(2027, 2, 1),
    });

    expect(mocks.scheduleCalendarReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: event.id }),
      Date.UTC(2027, 2, 8, 5, 0, 0) - 60 * MINUTE_MS
    );
  });

  it('cancels the old schedule and reschedules on edit without prompting', async () => {
    const startAt = NOW + 2 * CALENDAR_HOUR_MS;
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt,
      remindMinutes: 30,
    });

    const first = await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: NOW,
    });
    mocks.scheduleCalendarReminder.mockResolvedValueOnce('notification-2');

    const moved = await updateCalendarEvent(db, USER_ID, event.id, {
      startAt: startAt + 3 * CALENDAR_HOUR_MS,
    });
    const synced = await syncCalendarEventReminder(db, USER_ID, moved, {
      requestPermission: false,
      now: NOW,
    });

    expect(mocks.cancelCalendarReminder).toHaveBeenCalledWith(first.notificationId);
    expect(mocks.requestNotificationPermission).toHaveBeenCalledTimes(1);
    expect(mocks.scheduleCalendarReminder).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: event.id }),
      startAt + 3 * CALENDAR_HOUR_MS - 30 * MINUTE_MS
    );
    expect(synced.notificationId).toBe('notification-2');
  });

  it('cancels and clears the schedule when the reminder is removed', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
      remindMinutes: 30,
    });

    const first = await syncCalendarEventReminder(db, USER_ID, event, {
      requestPermission: true,
      now: NOW,
    });
    const cleared = await updateCalendarEvent(db, USER_ID, event.id, {
      remindMinutes: null,
    });
    const synced = await syncCalendarEventReminder(db, USER_ID, cleared, {
      requestPermission: false,
      now: NOW,
    });

    expect(mocks.cancelCalendarReminder).toHaveBeenCalledWith(first.notificationId);
    expect(synced.notificationId).toBeNull();
    await expect(getCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      notificationId: null,
    });
  });
});

describe('calendar reminder rebuild', () => {
  let db: TestDb;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.requestNotificationPermission.mockResolvedValue(true);
    mocks.scheduleCalendarReminder.mockResolvedValue('notification-new');
    mocks.cancelCalendarReminder.mockResolvedValue(undefined);
    mocks.getScheduledReminderIds.mockResolvedValue(new Set<string>());

    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('rebuilds missing schedules without prompting for permission', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
      remindMinutes: 30,
    });

    await rebuildCalendarReminders(db, USER_ID, NOW);

    expect(mocks.requestNotificationPermission).not.toHaveBeenCalled();
    expect(mocks.scheduleCalendarReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: event.id }),
      NOW + 2 * CALENDAR_HOUR_MS - 30 * MINUTE_MS
    );
    await expect(getCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      notificationId: 'notification-new',
    });
  });

  it('leaves an existing OS schedule untouched', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
      remindMinutes: 30,
    });
    await db.runAsync(
      "UPDATE calendar_events SET notification_id = 'existing' WHERE id = ?",
      event.id
    );
    mocks.getScheduledReminderIds.mockResolvedValueOnce(new Set(['existing']));

    await rebuildCalendarReminders(db, USER_ID, NOW);

    expect(mocks.scheduleCalendarReminder).not.toHaveBeenCalled();
    expect(mocks.cancelCalendarReminder).not.toHaveBeenCalled();
  });

  it('replaces a schedule the OS no longer has', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
      remindMinutes: 30,
    });
    await db.runAsync(
      "UPDATE calendar_events SET notification_id = 'lost' WHERE id = ?",
      event.id
    );

    await rebuildCalendarReminders(db, USER_ID, NOW);

    expect(mocks.cancelCalendarReminder).toHaveBeenCalledWith('lost');
    expect(mocks.scheduleCalendarReminder).toHaveBeenCalledTimes(1);
    await expect(getCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      notificationId: 'notification-new',
    });
  });

  it('clears schedules whose reminder has already passed', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Past reminder',
      startAt: NOW + 10 * MINUTE_MS,
      remindMinutes: 30,
    });
    await db.runAsync(
      "UPDATE calendar_events SET notification_id = 'stale' WHERE id = ?",
      event.id
    );

    await rebuildCalendarReminders(db, USER_ID, NOW);

    expect(mocks.cancelCalendarReminder).toHaveBeenCalledWith('stale');
    expect(mocks.scheduleCalendarReminder).not.toHaveBeenCalled();
    await expect(getCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      notificationId: null,
    });
  });

  it('clears a stale schedule after the reminder was removed', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'No reminder',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
    });
    await db.runAsync(
      "UPDATE calendar_events SET notification_id = 'stale' WHERE id = ?",
      event.id
    );

    await rebuildCalendarReminders(db, USER_ID, NOW);

    expect(mocks.cancelCalendarReminder).toHaveBeenCalledWith('stale');
    expect(mocks.scheduleCalendarReminder).not.toHaveBeenCalled();
    await expect(getCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      notificationId: null,
    });
  });

  it('does nothing when there are no reminders', async () => {
    await createCalendarEvent(db, USER_ID, {
      title: 'No reminder',
      startAt: NOW + 2 * CALENDAR_HOUR_MS,
    });

    await rebuildCalendarReminders(db, USER_ID, NOW);

    expect(mocks.getScheduledReminderIds).not.toHaveBeenCalled();
    expect(mocks.scheduleCalendarReminder).not.toHaveBeenCalled();
    expect(mocks.cancelCalendarReminder).not.toHaveBeenCalled();
  });
});
