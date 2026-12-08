import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';
import {
  createCalendarEvent,
  dateKeyToUtcStart,
  getDeviceTimeZone,
  getCalendarEvent,
  zonedDateTimeToUtcMs,
} from '@/engine/calendar/calendar';
import {
  buildCalendarIcs,
  escapeIcsText,
  foldIcsLine,
  importCalendarIcs,
  prepareCalendarIcsExport,
} from '@/engine/calendar/calendar-ics';

const mocks = vi.hoisted(() => ({
  writes: [] as string[],
}));

vi.mock('expo-file-system', () => {
  class Directory {
    exists = false;

    constructor(
      public base: string,
      public name: string
    ) {}

    create() {
      this.exists = true;
    }
  }

  class File {
    uri: string;
    exists = false;

    constructor(
      public directory: Directory,
      public name: string
    ) {
      this.uri = `${directory.base}/${name}`;
    }

    create() {
      this.exists = true;
    }

    delete() {
      this.exists = false;
    }

    async write(content: string) {
      mocks.writes.push(content);
    }
  }

  return { Directory, File, Paths: { cache: '/cache' } };
});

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

async function openSeededDatabase(): Promise<TestDb> {
  const db = openTestDatabase();
  await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  await seedUser(db);
  return db;
}

const BASIC_ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:timed-1
SUMMARY:Team sync
DESCRIPTION:Line one\\nLine two\\, with comma
LOCATION:Room 4
DTSTART;TZID=America/New_York:20260308T090000
DTEND;TZID=America/New_York:20260308T100000
RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3
BEGIN:VALARM
ACTION:DISPLAY
TRIGGER:-PT15M
END:VALARM
END:VEVENT
BEGIN:VEVENT
UID:all-day-1
SUMMARY:Launch
DTSTART;VALUE=DATE:20260309
DTEND;VALUE=DATE:20260311
END:VEVENT
END:VCALENDAR`;

describe('calendar ICS import', () => {
  let db: TestDb;

  beforeEach(async () => {
    mocks.writes = [];
    db = await openSeededDatabase();
  });

  afterEach(() => {
    db.close();
  });

  it('imports timed and all-day events with metadata and recurrence', async () => {
    const result = await importCalendarIcs(db, USER_ID, BASIC_ICS);

    expect(result).toMatchObject({ imported: 2, skipped: 0, invalid: 0 });
    expect(result.warnings).toEqual([]);

    const timed = await getCalendarEvent(db, USER_ID, result.events[0]!.id);
    const allDay = await getCalendarEvent(db, USER_ID, result.events[1]!.id);

    expect(timed).toMatchObject({
      title: 'Team sync',
      notes: 'Line one\nLine two, with comma',
      location: 'Room 4',
      timezone: 'America/New_York',
      remindMinutes: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=3',
      source: 'ics',
      externalUid: 'timed-1',
    });
    expect(timed!.startAt).toBe(
      zonedDateTimeToUtcMs(2026, 3, 8, 9, 0, 0, 'America/New_York')
    );
    expect(timed!.endAt).toBe(
      zonedDateTimeToUtcMs(2026, 3, 8, 10, 0, 0, 'America/New_York')
    );

    expect(allDay).toMatchObject({
      title: 'Launch',
      allDay: true,
      startAt: dateKeyToUtcStart('2026-03-09'),
      endAt: dateKeyToUtcStart('2026-03-11'),
      externalUid: 'all-day-1',
    });
  });

  it('skips events that were already imported', async () => {
    await importCalendarIcs(db, USER_ID, BASIC_ICS);

    const second = await importCalendarIcs(db, USER_ID, BASIC_ICS);

    expect(second).toMatchObject({ imported: 0, skipped: 2, invalid: 0 });
  });

  it('counts cancelled, exception and malformed events without failing the file', async () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:cancelled-1
STATUS:CANCELLED
SUMMARY:Cancelled
DTSTART:20260301T090000Z
END:VEVENT
BEGIN:VEVENT
UID:exception-1
RECURRENCE-ID:20260302T090000Z
SUMMARY:Exception
DTSTART:20260302T090000Z
END:VEVENT
BEGIN:VEVENT
UID:missing-start
SUMMARY:Missing start
END:VEVENT
BEGIN:VEVENT
UID:valid-1
SUMMARY:Valid
DTSTART:20260303T090000Z
END:VEVENT
END:VCALENDAR`;

    const result = await importCalendarIcs(db, USER_ID, ics);

    expect(result).toMatchObject({ imported: 1, skipped: 2, invalid: 1 });
    expect(result.events[0]!.title).toBe('Valid');
  });

  it('falls back to a single event when an RRULE is unsupported', async () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:bad-rule
SUMMARY:Hourly
DTSTART:20260301T090000Z
RRULE:FREQ=HOURLY
END:VEVENT
END:VCALENDAR`;

    const result = await importCalendarIcs(db, USER_ID, ics);

    expect(result.imported).toBe(1);
    expect(result.events[0]!.rrule).toBeNull();
    expect(result.warnings[0]).toContain('Unsupported repeat rule');
  });

  it('uses UTC for Z timestamps and the device zone for floating times', async () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:utc
SUMMARY:UTC event
DTSTART:20260301T090000Z
END:VEVENT
BEGIN:VEVENT
UID:floating
SUMMARY:Floating event
DTSTART:20260302T090000
END:VEVENT
END:VCALENDAR`;

    const result = await importCalendarIcs(db, USER_ID, ics);

    expect(result.imported).toBe(2);
    expect(result.events[0]!.startAt).toBe(Date.UTC(2026, 2, 1, 9, 0, 0));
    expect(result.events[0]!.timezone).toBe('UTC');
    expect(result.events[1]!.timezone).toBe(getDeviceTimeZone());
    expect(
      result.events[1]!.startAt
    ).toBe(
      zonedDateTimeToUtcMs(2026, 3, 2, 9, 0, 0, getDeviceTimeZone())
    );
  });

  it('generates a stable fallback UID when the file omits one', async () => {
    const ics = `BEGIN:VCALENDAR
BEGIN:VEVENT
SUMMARY:No UID
DTSTART:20260301T090000Z
END:VEVENT
END:VCALENDAR`;

    const first = await importCalendarIcs(db, USER_ID, ics);
    const second = await importCalendarIcs(db, USER_ID, ics);

    expect(first.imported).toBe(1);
    expect(first.events[0]!.externalUid).toMatch(/^ics-/);
    expect(second).toMatchObject({ imported: 0, skipped: 1 });
  });

  it('rejects empty and oversized payloads', async () => {
    await expect(importCalendarIcs(db, USER_ID, '')).rejects.toThrow(/empty/);
    await expect(
      importCalendarIcs(db, USER_ID, 'x'.repeat(5 * 1024 * 1024 + 1))
    ).rejects.toThrow(/too large/);
  });
});

describe('calendar ICS export', () => {
  let db: TestDb;

  beforeEach(async () => {
    mocks.writes = [];
    db = await openSeededDatabase();
  });

  afterEach(() => {
    db.close();
  });

  it('exports timed, all-day, recurring and reminder data', async () => {
    const timedStart = zonedDateTimeToUtcMs(
      2026,
      3,
      8,
      9,
      0,
      0,
      'America/New_York'
    );
    const timed = await createCalendarEvent(db, USER_ID, {
      title: 'Team sync',
      notes: 'Bring notes, agenda; and coffee',
      location: 'Room 4',
      startAt: timedStart,
      endAt: timedStart + 60 * 60 * 1000,
      timezone: 'America/New_York',
      remindMinutes: 15,
      rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=3',
    });
    const allDay = await createCalendarEvent(db, USER_ID, {
      title: 'Launch day',
      startAt: dateKeyToUtcStart('2026-03-09'),
      endAt: dateKeyToUtcStart('2026-03-10'),
      allDay: true,
    });

    const content = buildCalendarIcs([timed, allDay], {
      calendarName: 'My Orbit',
      now: Date.UTC(2026, 2, 1, 12, 0, 0),
    });

    expect(content).toContain('BEGIN:VCALENDAR\r\n');
    expect(content).toContain('X-WR-CALNAME:My Orbit');
    expect(content).toContain('DTSTART;TZID=America/New_York:20260308T090000');
    expect(content).toContain('DTEND;TZID=America/New_York:20260308T100000');
    expect(content).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3');
    expect(content).toContain('BEGIN:VALARM');
    expect(content).toContain('TRIGGER:-PT15M');
    expect(content).toContain('DTSTART;VALUE=DATE:20260309');
    expect(content).toContain('DTEND;VALUE=DATE:20260310');
    expect(content).toContain('DESCRIPTION:Bring notes\\, agenda\\; and coffee');
  });

  it('escapes text and folds long lines at 75 octets', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');

    const folded = foldIcsLine(`SUMMARY:${'x'.repeat(200)}`);
    const lines = folded.split('\r\n');

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((line) => line.length <= 75)).toBe(true);
    expect(lines.slice(1).every((line) => line.startsWith(' '))).toBe(true);
  });

  it('round-trips an exported calendar back through the importer', async () => {
    const startAt = Date.UTC(2026, 3, 1, 9, 0, 0);
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Round trip',
      notes: 'Notes',
      startAt,
      endAt: startAt + 30 * 60 * 1000,
      timezone: 'UTC',
      rrule: 'FREQ=DAILY;COUNT=2',
      remindMinutes: 10,
    });
    const content = buildCalendarIcs([event], {
      now: Date.UTC(2026, 2, 1),
    });

    const secondDb = await openSeededDatabase();

    try {
      const imported = await importCalendarIcs(secondDb, USER_ID, content);

      expect(imported.imported).toBe(1);
      expect(imported.events[0]).toMatchObject({
        title: 'Round trip',
        notes: 'Notes',
        rrule: 'FREQ=DAILY;COUNT=2',
        remindMinutes: 10,
        timezone: 'UTC',
      });
      expect(imported.events[0]!.startAt).toBe(startAt);
      expect(imported.events[0]!.endAt).toBe(startAt + 30 * 60 * 1000);
    } finally {
      secondDb.close();
    }
  });

  it('writes a shareable file into the cache', async () => {
    const event = await createCalendarEvent(db, USER_ID, {
      title: 'Export me',
      startAt: Date.UTC(2026, 2, 1, 9, 0, 0),
      timezone: 'UTC',
    });

    const prepared = await prepareCalendarIcsExport(db, USER_ID, {
      now: Date.UTC(2026, 2, 1),
    });

    expect(prepared).toMatchObject({
      fileName: 'orbit-calendar-2026-03-01.ics',
      mimeType: 'text/calendar',
      eventCount: 1,
      uri: '/cache/orbit-calendar-2026-03-01.ics',
    });
    expect(mocks.writes[0]).toContain(`UID:${event.id}@orbit.local`);
    expect(mocks.writes[0]).toContain('SUMMARY:Export me');
  });

  it('returns null when there is nothing to export', async () => {
    await expect(prepareCalendarIcsExport(db, USER_ID)).resolves.toBeNull();
  });
});
