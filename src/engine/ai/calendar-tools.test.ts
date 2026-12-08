import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';
import { searchCalendarEvents } from '@/engine/calendar/calendar';

import { CALENDAR_TOOLS } from '@/engine/ai/calendar-tools';

const notificationMocks = vi.hoisted(() => ({
  requestNotificationPermission: vi.fn(async () => true),
  scheduleCalendarReminder: vi.fn(async () => 'notification-1' as string | null),
  cancelCalendarReminder: vi.fn(async () => undefined),
  getScheduledReminderIds: vi.fn(async () => new Set<string>()),
}));

vi.mock('@/lib/notifications', () => notificationMocks);

type TestDb = ReturnType<typeof openTestDatabase>;

function tool(name: string) {
  const found = CALENDAR_TOOLS.find((entry) => entry.definition.name === name);

  if (!found) {
    throw new Error(`Missing tool ${name}`);
  }

  return found;
}

async function execute(name: string, db: TestDb, args: Record<string, unknown>) {
  return tool(name).execute({ db, userId: 1 }, args);
}

function json(content: string): Record<string, unknown> {
  return JSON.parse(content) as Record<string, unknown>;
}

describe('calendar agent tools', () => {
  let db: TestDb;

  beforeEach(async () => {
    vi.clearAllMocks();
    notificationMocks.requestNotificationPermission.mockResolvedValue(true);
    notificationMocks.scheduleCalendarReminder.mockResolvedValue('notification-1');
    notificationMocks.cancelCalendarReminder.mockResolvedValue(undefined);

    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      Date.now()
    );
  });

  afterEach(() => {
    db.close();
  });

  it('creates a timed event with a one-hour default and confirms in the trace', async () => {
    const result = await execute('calendar_create', db, {
      title: 'Team standup',
      start: '2026-11-20T17:00:00',
      timezone: 'Asia/Kolkata',
    });
    const payload = json(result.content);

    expect(payload.ok).toBe(true);
    expect(result.trace).toContain('Created “Team standup”');

    const event = payload.event as Record<string, unknown>;
    expect(event.end_at).toBe('2026-11-20T12:30:00.000Z');
    expect(event.start_at).toBe('2026-11-20T11:30:00.000Z');
    expect(event.timezone).toBe('Asia/Kolkata');
  });

  it('creates an all-day event and lists it for the date window', async () => {
    const created = await execute('calendar_create', db, {
      title: 'Launch day',
      start: '2026-03-08',
      all_day: true,
      timezone: 'America/New_York',
    });

    expect(json(created.content).ok).toBe(true);

    const listed = await execute('calendar_search', db, {
      from: '2026-03-08T00:00:00-05:00',
      to: '2026-03-09T00:00:00-04:00',
    });
    const payload = json(listed.content);

    expect(listed.trace).toContain('Searched Orbit Calendar');
    expect(payload.count).toBe(1);
    expect(payload.events).toEqual([
      expect.objectContaining({
        title: 'Launch day',
        all_day: true,
        start_date: '2026-03-08',
        end_date: '2026-03-09',
      }),
    ]);
  });

  it('filters by title and returns ISO timestamps', async () => {
    await execute('calendar_create', db, {
      title: 'Roadmap planning',
      start: '2026-11-20T17:00:00Z',
    });
    await execute('calendar_create', db, {
      title: 'Team standup',
      start: '2026-11-20T18:00:00Z',
    });

    const listed = await execute('calendar_search', db, {
      from: '2026-11-01T00:00:00Z',
      to: '2026-12-01T00:00:00Z',
      title: 'roadmap',
    });
    const payload = json(listed.content);

    expect(payload.count).toBe(1);
    expect(payload.events).toEqual([
      expect.objectContaining({
        title: 'Roadmap planning',
        start_at: '2026-11-20T17:00:00.000Z',
        end_at: '2026-11-20T18:00:00.000Z',
      }),
    ]);
  });

  it('updates and deletes by eventId', async () => {
    const created = await execute('calendar_create', db, {
      title: 'Planning',
      start: '2026-11-20T17:00:00Z',
    });
    const eventId = (json(created.content).event as Record<string, unknown>).id as string;

    const updated = await execute('calendar_update', db, {
      eventId,
      title: 'Roadmap planning',
      start: '2026-11-20T18:00:00Z',
    });

    expect(json(updated.content).event).toMatchObject({
      id: eventId,
      title: 'Roadmap planning',
      start_at: '2026-11-20T18:00:00.000Z',
      end_at: '2026-11-20T19:00:00.000Z',
    });

    const deleted = await execute('calendar_delete', db, { eventId });

    expect(json(deleted.content)).toMatchObject({ deleted: eventId, title: 'Roadmap planning' });
    expect(await searchCalendarEvents(db, 1, { eventId })).toMatchObject({ events: [] });
  });

  it('rejects invalid ranges and missing titles without writing', async () => {
    const invalid = await execute('calendar_create', db, {
      title: 'Backwards',
      start: '2026-11-20T18:00:00Z',
      end: '2026-11-20T17:00:00Z',
    });
    const missing = await execute('calendar_create', db, {
      title: '   ',
      start: '2026-11-20T18:00:00Z',
    });

    expect(json(invalid.content)).toMatchObject({ ok: false });
    expect(json(missing.content)).toMatchObject({ ok: false });
    expect(await searchCalendarEvents(db, 1, { from: 0, to: Date.now() + 1 })).toMatchObject({
      events: [],
    });
  });

  it('requires an id for updates and deletes', async () => {
    await expect(
      execute('calendar_update', db, { title: 'No id' })
    ).resolves.toMatchObject({ content: expect.stringContaining('eventId is required') });
    await expect(
      execute('calendar_delete', db, {})
    ).resolves.toMatchObject({ content: expect.stringContaining('eventId is required') });
  });

  it('creates a recurring event with a reminder and schedules it', async () => {
    const start = '2027-02-15T17:00:00Z';
    const created = await execute('calendar_create', db, {
      title: 'Weekly sync',
      start,
      rrule: 'FREQ=WEEKLY;COUNT=4',
      remind_minutes: 30,
    });
    const payload = json(created.content);
    const event = payload.event as Record<string, unknown>;

    expect(payload.ok).toBe(true);
    expect(event.rrule).toBe('FREQ=WEEKLY;COUNT=4');
    expect(event.reminder_scheduled).toBe(true);
    expect(notificationMocks.requestNotificationPermission).toHaveBeenCalledTimes(1);
    expect(notificationMocks.scheduleCalendarReminder).toHaveBeenCalledWith(
      expect.objectContaining({ id: event.id }),
      Date.parse(start) - 30 * 60 * 1000
    );
  });

  it('lists each occurrence of a recurring event in the window', async () => {
    const created = await execute('calendar_create', db, {
      title: 'Daily standup',
      start: '2027-02-15T17:00:00Z',
      rrule: 'FREQ=DAILY;COUNT=3',
    });
    const eventId = (json(created.content).event as Record<string, unknown>).id;

    const listed = await execute('calendar_search', db, {
      from: '2027-02-16T00:00:00Z',
      to: '2027-02-18T00:00:00Z',
    });
    const payload = json(listed.content);

    expect(payload.count).toBe(2);
    expect(payload.events).toEqual([
      expect.objectContaining({
        id: eventId,
        title: 'Daily standup',
        start_at: '2027-02-16T17:00:00.000Z',
      }),
      expect.objectContaining({
        id: eventId,
        title: 'Daily standup',
        start_at: '2027-02-17T17:00:00.000Z',
      }),
    ]);
  });

  it('reschedules the whole series when a recurring event is edited', async () => {
    const created = await execute('calendar_create', db, {
      title: 'Weekly sync',
      start: '2027-02-15T17:00:00Z',
      rrule: 'FREQ=WEEKLY;COUNT=4',
      remind_minutes: 30,
    });
    const event = json(created.content).event as Record<string, unknown>;
    notificationMocks.scheduleCalendarReminder.mockResolvedValueOnce('notification-2');

    const updated = await execute('calendar_update', db, {
      eventId: event.id,
      start: '2027-02-16T17:00:00Z',
    });
    const updatedEvent = json(updated.content).event as Record<string, unknown>;

    expect(updatedEvent).toMatchObject({
      id: event.id,
      rrule: 'FREQ=WEEKLY;COUNT=4',
      start_at: '2027-02-16T17:00:00.000Z',
      reminder_scheduled: true,
    });
    expect(notificationMocks.cancelCalendarReminder).toHaveBeenCalledWith(
      'notification-1'
    );
    expect(notificationMocks.scheduleCalendarReminder).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: event.id }),
      Date.parse('2027-02-16T17:00:00Z') - 30 * 60 * 1000
    );
  });

  it('cancels the scheduled reminder when the event is deleted', async () => {
    const created = await execute('calendar_create', db, {
      title: 'Planning',
      start: '2027-02-15T17:00:00Z',
      remind_minutes: 15,
    });
    const event = json(created.content).event as Record<string, unknown>;

    const deleted = await execute('calendar_delete', db, { eventId: event.id });

    expect(json(deleted.content)).toMatchObject({ deleted: event.id });
    expect(notificationMocks.cancelCalendarReminder).toHaveBeenCalledWith(
      'notification-1'
    );
  });
});
