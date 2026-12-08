import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';
import {
  CalendarError,
  CALENDAR_MAX_OCCURRENCES,
  addDaysToDateKey,
  createCalendarEvent,
  dateKeyToUtcStart,
  deleteCalendarEvent,
  expandCalendarOccurrences,
  formatCalendarEventWhen,
  normalizeRecurrenceRule,
  parseCalendarInstant,
  parseRecurrenceRule,
  searchCalendarEvents,
  updateCalendarEvent,
  utcStartToDateKey,
  zonedDateTimeToUtcMs,
  type CalendarEvent,
} from '@/engine/calendar/calendar';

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

  it('stores recurrence rules and expands them when searching', async () => {
    const startAt = Date.UTC(2026, 0, 5, 9, 0, 0);
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Weekly sync',
      startAt,
      endAt: startAt + 60 * 60 * 1000,
      rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=3',
      timezone: 'UTC',
    });

    expect(event.rrule).toBe('FREQ=WEEKLY;BYDAY=MO;COUNT=3');

    const found = await searchCalendarEvents(db, USER_ID, {
      from: Date.UTC(2026, 0, 12, 0, 0, 0),
      to: Date.UTC(2026, 0, 19, 0, 0, 0),
      timezone: 'UTC',
    });

    expect(found.events).toHaveLength(1);
    expect(found.events[0]).toMatchObject({ id: event.id, title: 'Weekly sync' });
    expect(found.events[0]!.startAt).toBe(Date.UTC(2026, 0, 12, 9, 0, 0));

    const updated = await updateCalendarEvent(db, USER_ID, event.id, { rrule: null });
    expect(updated.rrule).toBeNull();
  });

  it('rejects invalid recurrence rules without writing', async () => {
    const startAt = Date.UTC(2026, 0, 5, 9, 0, 0);

    await expect(
      createCalendarEvent(db, USER_ID, {
        title: 'Bad recurrence',
        startAt,
        rrule: 'FREQ=HOURLY',
      })
    ).rejects.toThrow('FREQ');

    const found = await searchCalendarEvents(db, USER_ID, {
      from: startAt - 1,
      to: startAt + 1,
      timezone: 'UTC',
    });
    expect(found.events).toHaveLength(0);

    await expect(
      updateCalendarEvent(db, USER_ID, 'missing-event', { rrule: 'FREQ=DAILY' })
    ).rejects.toThrow('Event not found');
  });

  it('falls back to the base event when a stored recurrence rule is malformed', async () => {
    const startAt = Date.UTC(2026, 0, 5, 9, 0, 0);
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Legacy series',
      startAt,
      timezone: 'UTC',
    });

    await db.runAsync(
      "UPDATE calendar_events SET rrule = 'FREQ=HOURLY' WHERE id = ?",
      event.id
    );

    const found = await searchCalendarEvents(db, USER_ID, {
      from: Date.UTC(2026, 0, 5, 0, 0, 0),
      to: Date.UTC(2026, 0, 6, 0, 0, 0),
      timezone: 'UTC',
    });

    expect(found.events.map((entry) => entry.id)).toEqual([event.id]);
    expect(found.events[0]!.startAt).toBe(startAt);
  });
});

const SERIES_START = Date.UTC(2026, 0, 5, 9, 0, 0);

function seriesEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  const startAt = overrides.startAt ?? SERIES_START;

  return {
    id: 'series-1',
    userId: USER_ID,
    title: 'Series',
    notes: null,
    location: null,
    startAt,
    endAt: overrides.endAt ?? startAt + 60 * 60 * 1000,
    allDay: false,
    timezone: 'UTC',
    remindMinutes: null,
    notificationId: null,
    rrule: 'FREQ=DAILY',
    source: 'orbit',
    externalUid: null,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe('calendar recurrence', () => {
  it('parses and normalizes the supported RRULE subset', () => {
    expect(
      parseRecurrenceRule('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,MO;COUNT=5')
    ).toEqual({
      freq: 'WEEKLY',
      interval: 2,
      count: 5,
      until: null,
      byDay: [1, 3],
    });

    expect(
      normalizeRecurrenceRule('freq=weekly;byday=we,mo;count=5;interval=2')
    ).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5');

    expect(parseRecurrenceRule('FREQ=DAILY;UNTIL=20260103T090000Z').until).toBe(
      Date.UTC(2026, 0, 3, 9, 0, 0)
    );
    expect(parseRecurrenceRule('FREQ=DAILY;UNTIL=20260103').until).toBe(
      Date.UTC(2026, 0, 4) - 1
    );
  });

  it('rejects unsupported or ambiguous recurrence rules', () => {
    expect(() => parseRecurrenceRule('')).toThrow('empty');
    expect(() => parseRecurrenceRule('FREQ=HOURLY')).toThrow('FREQ');
    expect(() => parseRecurrenceRule('FREQ=DAILY;COUNT=0')).toThrow('COUNT');
    expect(() => parseRecurrenceRule('FREQ=DAILY;COUNT=501')).toThrow('500');
    expect(() => parseRecurrenceRule('FREQ=DAILY;INTERVAL=0')).toThrow('INTERVAL');
    expect(() => parseRecurrenceRule('FREQ=DAILY;BYDAY=MO')).toThrow('BYDAY');
    expect(() => parseRecurrenceRule('FREQ=WEEKLY;BYDAY=XX')).toThrow('BYDAY');
    expect(() => parseRecurrenceRule('FREQ=DAILY;COUNT=2;UNTIL=20260103')).toThrow(
      'COUNT and UNTIL'
    );
    expect(() => parseRecurrenceRule('FREQ=DAILY;WKST=MO')).toThrow('Unsupported');
  });

  it('expands daily series and respects COUNT', () => {
    const event = seriesEvent({ rrule: 'FREQ=DAILY;COUNT=3' });
    const expansion = expandCalendarOccurrences(event, {
      from: SERIES_START,
      to: SERIES_START + 10 * 24 * 60 * 60 * 1000,
    });

    expect(expansion.truncated).toBe(false);
    expect(expansion.occurrences.map((entry) => entry.startAt)).toEqual([
      SERIES_START,
      SERIES_START + 24 * 60 * 60 * 1000,
      SERIES_START + 2 * 24 * 60 * 60 * 1000,
    ]);
  });

  it('expands weekly BYDAY series from the base week', () => {
    const event = seriesEvent({ rrule: 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4' });
    const expansion = expandCalendarOccurrences(event, {
      from: SERIES_START,
      to: SERIES_START + 20 * 24 * 60 * 60 * 1000,
    });

    expect(expansion.occurrences.map((entry) => entry.startAt)).toEqual([
      Date.UTC(2026, 0, 5, 9, 0, 0),
      Date.UTC(2026, 0, 7, 9, 0, 0),
      Date.UTC(2026, 0, 12, 9, 0, 0),
      Date.UTC(2026, 0, 14, 9, 0, 0),
    ]);
  });

  it('skips invalid monthly and yearly dates', () => {
    const monthly = expandCalendarOccurrences(
      seriesEvent({
        startAt: Date.UTC(2026, 0, 31, 9, 0, 0),
        rrule: 'FREQ=MONTHLY;COUNT=3',
      }),
      {
        from: Date.UTC(2026, 0, 31, 9, 0, 0),
        to: Date.UTC(2027, 0, 1),
      }
    );

    expect(monthly.occurrences.map((entry) => entry.startAt)).toEqual([
      Date.UTC(2026, 0, 31, 9, 0, 0),
      Date.UTC(2026, 2, 31, 9, 0, 0),
      Date.UTC(2026, 4, 31, 9, 0, 0),
    ]);

    const leap = expandCalendarOccurrences(
      seriesEvent({
        startAt: Date.UTC(2024, 1, 29, 9, 0, 0),
        rrule: 'FREQ=YEARLY;COUNT=2',
      }),
      {
        from: Date.UTC(2024, 1, 29, 9, 0, 0),
        to: Date.UTC(2029, 0, 1),
      }
    );

    expect(leap.occurrences.map((entry) => entry.startAt)).toEqual([
      Date.UTC(2024, 1, 29, 9, 0, 0),
      Date.UTC(2028, 1, 29, 9, 0, 0),
    ]);
  });

  it('treats UNTIL as inclusive and caps a series at 500 occurrences', () => {
    const until = expandCalendarOccurrences(
      seriesEvent({
        startAt: Date.UTC(2026, 0, 1, 9, 0, 0),
        rrule: 'FREQ=DAILY;UNTIL=20260103T090000Z',
      }),
      {
        from: Date.UTC(2026, 0, 1, 9, 0, 0),
        to: Date.UTC(2026, 0, 10, 9, 0, 0),
      }
    );

    expect(until.occurrences.map((entry) => entry.startAt)).toEqual([
      Date.UTC(2026, 0, 1, 9, 0, 0),
      Date.UTC(2026, 0, 2, 9, 0, 0),
      Date.UTC(2026, 0, 3, 9, 0, 0),
    ]);

    const capped = expandCalendarOccurrences(seriesEvent({ rrule: 'FREQ=DAILY' }), {
      from: SERIES_START,
      to: SERIES_START + 600 * 24 * 60 * 60 * 1000,
    });

    expect(capped.occurrences).toHaveLength(CALENDAR_MAX_OCCURRENCES);
    expect(capped.truncated).toBe(true);
  });

  it('expands all-day series as floating dates', () => {
    const event = seriesEvent({
      startAt: dateKeyToUtcStart('2026-03-08'),
      endAt: dateKeyToUtcStart('2026-03-09'),
      allDay: true,
      timezone: 'America/New_York',
      rrule: 'FREQ=DAILY;COUNT=3',
    });

    const expansion = expandCalendarOccurrences(event, {
      from: dateKeyToUtcStart('2026-03-08'),
      to: dateKeyToUtcStart('2026-03-12'),
    });

    expect(expansion.occurrences.map((entry) => entry.startAt)).toEqual([
      dateKeyToUtcStart('2026-03-08'),
      dateKeyToUtcStart('2026-03-09'),
      dateKeyToUtcStart('2026-03-10'),
    ]);
  });

  it('keeps the local wall-clock time across a DST change', () => {
    const startAt = zonedDateTimeToUtcMs(2026, 3, 1, 9, 0, 0, 'America/New_York');
    const event = seriesEvent({
      startAt,
      endAt: startAt + 60 * 60 * 1000,
      timezone: 'America/New_York',
      rrule: 'FREQ=WEEKLY;COUNT=3',
    });

    const expansion = expandCalendarOccurrences(event, {
      from: startAt,
      to: startAt + 20 * 24 * 60 * 60 * 1000,
    });

    expect(expansion.occurrences.map((entry) => entry.startAt)).toEqual([
      zonedDateTimeToUtcMs(2026, 3, 1, 9, 0, 0, 'America/New_York'),
      zonedDateTimeToUtcMs(2026, 3, 8, 9, 0, 0, 'America/New_York'),
      zonedDateTimeToUtcMs(2026, 3, 15, 9, 0, 0, 'America/New_York'),
    ]);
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
