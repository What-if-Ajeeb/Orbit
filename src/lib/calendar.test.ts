import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from './db';
import { openTestDatabase } from '@/testing/node-sqlite';
import {
  CalendarError,
  addDaysToDateKey,
  createCalendarEvent,
  dateKeyToUtcStart,
  deleteCalendarEvent,
  formatCalendarEventWhen,
  parseCalendarInstant,
  searchCalendarEvents,
  updateCalendarEvent,
  utcStartToDateKey,
  zonedDateTimeToUtcMs,
} from './calendar';

type TestDb = ReturnType<typeof openTestDatabase>;

const USER_ID = 1;

async function seedUser(db: TestDb) {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
    USER_ID,
    Date.now()
  );
}

describe('local calendar storage', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('stores a timed event with a one-hour default and returns ISO timestamps', async () => {
    const startAt = Date.UTC(2026, 10, 20, 12, 0, 0);
    const event = await createCalendarEvent(db, USER_ID, {
      title: '  Team   standup  ',
      startAt,
      source: 'agent',
    });

    expect(event.title).toBe('Team standup');
    expect(event.endAt).toBe(startAt + 60 * 60 * 1000);
    expect(event.timezone).toBeTruthy();
    expect(event.source).toBe('agent');

    const found = await searchCalendarEvents(db, USER_ID, {
      eventId: event.id,
    });

    expect(found.events).toHaveLength(1);
    expect(new Date(found.events[0]!.startAt).toISOString()).toBe(
      new Date(startAt).toISOString()
    );
  });

  it('stores all-day dates at UTC midnight and searches them by local date', async () => {
    const startKey = '2026-03-08';
    const startAt = dateKeyToUtcStart(startKey);
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Launch day',
      startAt,
      endAt: dateKeyToUtcStart(addDaysToDateKey(startKey, 1)),
      allDay: true,
      timezone: 'America/New_York',
    });

    expect(event.allDay).toBe(true);
    expect(event.startAt).toBe(Date.UTC(2026, 2, 8));
    expect(event.endAt).toBe(Date.UTC(2026, 2, 9));
    expect(utcStartToDateKey(event.startAt)).toBe(startKey);
    expect(formatCalendarEventWhen(event)).toContain('all day');

    const found = await searchCalendarEvents(db, USER_ID, {
      from: dateKeyToUtcStart(startKey) + 12 * 60 * 60 * 1000,
      to: dateKeyToUtcStart(addDaysToDateKey(startKey, 1)) + 12 * 60 * 60 * 1000,
    });

    expect(found.events.map((entry) => entry.id)).toEqual([event.id]);
  });

  it('compares all-day windows in the requested timezone', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Launch day',
      startAt: dateKeyToUtcStart('2026-03-08'),
      endAt: dateKeyToUtcStart('2026-03-09'),
      allDay: true,
      timezone: 'Pacific/Kiritimati',
    });

    const found = await searchCalendarEvents(db, USER_ID, {
      // 2026-03-08 00:00 to 2026-03-09 00:00 in UTC+14.
      from: Date.UTC(2026, 2, 7, 10, 0, 0),
      to: Date.UTC(2026, 2, 8, 10, 0, 0),
      timezone: 'Pacific/Kiritimati',
    });

    expect(found.events.map((entry) => entry.id)).toEqual([event.id]);
  });

  it('shows the inclusive end date for multi-day all-day events', () => {
    const start = dateKeyToUtcStart('2026-03-08');
    const single = formatCalendarEventWhen({
      startAt: start,
      endAt: dateKeyToUtcStart('2026-03-09'),
      allDay: true,
      timezone: 'UTC',
    }).replace(' (all day)', '');
    const lastDay = formatCalendarEventWhen({
      startAt: dateKeyToUtcStart('2026-03-09'),
      endAt: dateKeyToUtcStart('2026-03-10'),
      allDay: true,
      timezone: 'UTC',
    }).replace(' (all day)', '');

    expect(
      formatCalendarEventWhen({
        startAt: start,
        endAt: dateKeyToUtcStart('2026-03-10'),
        allDay: true,
        timezone: 'UTC',
      })
    ).toBe(`${single} – ${lastDay} (all day)`);
  });

  it('updates only the supplied fields and preserves duration', async () => {
    const startAt = Date.UTC(2026, 10, 20, 12, 0, 0);
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Planning',
      startAt,
      endAt: startAt + 2 * 60 * 60 * 1000,
    });

    const updated = await updateCalendarEvent(db, USER_ID, event.id, {
      title: 'Roadmap planning',
      startAt: startAt + 3 * 60 * 60 * 1000,
    });

    expect(updated.title).toBe('Roadmap planning');
    expect(updated.startAt).toBe(startAt + 3 * 60 * 60 * 1000);
    expect(updated.endAt - updated.startAt).toBe(2 * 60 * 60 * 1000);
  });

  it('deletes an event and refuses unknown ids', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Delete me',
      startAt: Date.UTC(2026, 10, 20, 12, 0, 0),
    });

    await expect(deleteCalendarEvent(db, USER_ID, event.id)).resolves.toMatchObject({
      title: 'Delete me',
    });
    await expect(
      deleteCalendarEvent(db, USER_ID, event.id)
    ).rejects.toBeInstanceOf(CalendarError);
  });

  it('validates titles, notes, ranges and all-day alignment', async () => {
    const startAt = Date.UTC(2026, 10, 20, 12, 0, 0);

    await expect(
      createCalendarEvent(db, USER_ID, { title: '   ', startAt })
    ).rejects.toThrow('title is required');

    await expect(
      createCalendarEvent(db, USER_ID, {
        title: 'x'.repeat(201),
        startAt,
      })
    ).rejects.toThrow('200 characters');

    await expect(
      createCalendarEvent(db, USER_ID, {
        title: 'Too long notes',
        startAt,
        notes: 'x'.repeat(5_001),
      })
    ).rejects.toThrow('5000 characters');

    await expect(
      createCalendarEvent(db, USER_ID, {
        title: 'Backwards',
        startAt,
        endAt: startAt - 1,
      })
    ).rejects.toThrow('after the start');

    await expect(
      createCalendarEvent(db, USER_ID, {
        title: 'Too long',
        startAt,
        endAt: startAt + 367 * 24 * 60 * 60 * 1000,
      })
    ).rejects.toThrow('366 days');

    await expect(
      createCalendarEvent(db, USER_ID, {
        title: 'Bad all-day',
        startAt: startAt + 1,
        endAt: startAt + 2,
        allDay: true,
      })
    ).rejects.toThrow('UTC midnight');
  });
});

describe('calendar migration', () => {
  it('adds the calendar tools to an existing selected agent config', async () => {
    const db = openTestDatabase();

    try {
      await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
      await db.runAsync(
        `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
         VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
        Date.now()
      );
      await db.runAsync(
        `INSERT INTO agent_configs
           (user_id, agent_id, instructions, memory, tool_access_mode, allowed_tools, created_at, updated_at)
         VALUES (1, 'master', '', '', 'selected', '["list_tasks"]', 1, 1)`
      );
      await db.execAsync('PRAGMA user_version = 24');

      await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });

      const row = await db.getFirstAsync<{ allowed_tools: string }>(
        "SELECT allowed_tools FROM agent_configs WHERE user_id = 1 AND agent_id = 'master'"
      );

      expect(JSON.parse(row?.allowed_tools ?? '[]')).toEqual(
        expect.arrayContaining([
          'list_tasks',
          'calendar_search',
          'calendar_create',
          'calendar_update',
          'calendar_delete',
        ])
      );
    } finally {
      db.close();
    }
  });
});

describe('calendar timezone helpers', () => {
  it('converts wall-clock times around the US spring DST change', () => {
    expect(
      zonedDateTimeToUtcMs(2026, 3, 8, 1, 30, 0, 'America/New_York')
    ).toBe(Date.UTC(2026, 2, 8, 6, 30, 0));
    expect(
      zonedDateTimeToUtcMs(2026, 3, 8, 3, 30, 0, 'America/New_York')
    ).toBe(Date.UTC(2026, 2, 8, 7, 30, 0));
  });

  it('converts wall-clock times around the US fall DST change', () => {
    expect(
      zonedDateTimeToUtcMs(2026, 11, 1, 0, 30, 0, 'America/New_York')
    ).toBe(Date.UTC(2026, 10, 1, 4, 30, 0));
    expect(
      zonedDateTimeToUtcMs(2026, 11, 1, 3, 30, 0, 'America/New_York')
    ).toBe(Date.UTC(2026, 10, 1, 8, 30, 0));
  });

  it('rejects impossible calendar dates and clock times', () => {
    expect(parseCalendarInstant('2026-02-30T09:00:00', 'UTC')).toBeNull();
    expect(parseCalendarInstant('2026-13-01T09:00:00', 'UTC')).toBeNull();
    expect(parseCalendarInstant('2026-01-02T25:00:00', 'UTC')).toBeNull();
    expect(parseCalendarInstant('2026-01-02T09:61:00', 'UTC')).toBeNull();
  });

  it('parses bare local times in the requested zone and keeps explicit offsets', () => {
    expect(parseCalendarInstant('2026-01-02T09:00:00', 'America/New_York')).toBe(
      Date.UTC(2026, 0, 2, 14, 0, 0)
    );
    expect(
      parseCalendarInstant('2026-01-02T09:00:00-05:00', 'America/New_York')
    ).toBe(Date.UTC(2026, 0, 2, 14, 0, 0));
    expect(
      parseCalendarInstant('2026-07-02T09:00:00', 'America/New_York')
    ).toBe(Date.UTC(2026, 6, 2, 13, 0, 0));
  });
});
