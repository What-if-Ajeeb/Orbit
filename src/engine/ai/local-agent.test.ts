import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SQLiteDatabase } from 'expo-sqlite';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';
import { createCalendarEvent, searchCalendarEvents } from '@/engine/calendar/calendar';
import { runLocalAgent } from '@/engine/ai/local-agent';
import { ORBIT_SHORT_GREETING } from '@/engine/chat/orbit-greeting';

const fileMocks = vi.hoisted(() => ({ writes: [] as string[] }));

vi.mock('@/lib/notifications', () => ({
  cancelTaskReminder: vi.fn(async () => undefined),
  requestNotificationPermission: vi.fn(async () => true),
  scheduleTaskReminder: vi.fn(async () => undefined),
}));

vi.mock('@/engine/buddy/rewards', () => ({
  rewardTaskComplete: vi.fn(async () => undefined),
}));

vi.mock('@/engine/calendar/calendar-reminders', () => ({
  rebuildCalendarReminders: vi.fn(async () => undefined),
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
      fileMocks.writes.push(content);
    }
  }

  return { Directory, File, Paths: { cache: '/cache' } };
});

const db = {} as SQLiteDatabase;

describe('local agent greeting', () => {
  it('shows the full introduction the first time', async () => {
    const result = await runLocalAgent(db, 1, 'hi');

    expect(result.reply).toContain('system mode');
    expect(result.reply).toContain('Add task pay electricity bill tomorrow 5pm');
  });

  it('shows the short line once the conversation has been greeted', async () => {
    const result = await runLocalAgent(db, 1, 'hello', undefined, true);

    expect(result.reply).toBe(ORBIT_SHORT_GREETING);
    expect(result.reply).not.toContain('system mode');
  });

  it('does not greet twice after a non-greeting turn', async () => {
    const first = await runLocalAgent(db, 1, 'namaste');
    const second = await runLocalAgent(db, 1, 'hey', undefined, true);

    expect(first.reply).toContain('system mode');
    expect(second.reply).toBe(ORBIT_SHORT_GREETING);
  });
});

describe('local calendar fallback', () => {
  it('creates an event from Hinglish chat through the calendar tool', async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const execute = vi.fn(async (tool: string, args: Record<string, unknown>) => {
      calls.push({ tool, args });
      return {
        success: true,
        content: JSON.stringify({
          ok: true,
          event: {
            id: 'evt_1',
            title: args.title,
            when_label: 'Fri, 4 Dec, 5:00 am',
          },
        }),
      };
    });

    const result = await runLocalAgent(
      db,
      1,
      'Kal subah 5 baje meeting hai, set kar do',
      execute
    );

    expect(calls[0]).toMatchObject({
      tool: 'calendar_create',
      args: { title: 'meeting' },
    });
    expect(calls[0]?.args.start).toEqual(expect.any(String));
    expect(calls[0]?.args.end).toEqual(expect.any(String));
    expect(result.reply).toContain('meeting');
    expect(result.traces).toHaveLength(1);
  });

  it('asks for a clock time when the request only includes a date', async () => {
    const execute = vi.fn();

    const result = await runLocalAgent(db, 1, 'Kal meeting hai, set kar do', execute);

    expect(execute).not.toHaveBeenCalled();
    expect(result.reply).toContain('time');
    expect(result.traces).toEqual([]);
  });

  it('lists a day of events from chat', async () => {
    const execute = vi.fn(async () => ({
      success: true,
      content: JSON.stringify({
        ok: true,
        events: [
          {
            id: 'evt_1',
            title: 'Meeting',
            when_label: 'Thu, 3 Dec, 6:00 pm',
          },
        ],
      }),
    }));

    const result = await runLocalAgent(
      db,
      1,
      'Kal ke events dikhao',
      execute
    );

    expect(execute).toHaveBeenCalledWith(
      'calendar_search',
      expect.objectContaining({ from: expect.any(String), to: expect.any(String) })
    );
    expect(result.reply).toContain('1 event');
    expect(result.reply).toContain('Meeting');
  });

  it('updates a matching event instead of creating a duplicate', async () => {
    const calls: string[] = [];
    const execute = vi.fn(async (tool: string) => {
      calls.push(tool);

      if (tool === 'calendar_search') {
        return {
          success: true,
          content: JSON.stringify({
            ok: true,
            events: [{ id: 'evt_1', title: 'Meeting', when_label: 'Thu, 3 Dec, 6:00 pm' }],
          }),
        };
      }

      return {
        success: true,
        content: JSON.stringify({
          ok: true,
          event: { id: 'evt_1', title: 'Meeting', when_label: 'Thu, 3 Dec, 7:00 pm' },
        }),
      };
    });

    const result = await runLocalAgent(db, 1, 'Meeting 6 baje kar do', execute);

    expect(calls).toEqual(['calendar_search', 'calendar_update']);
    expect(execute).toHaveBeenLastCalledWith(
      'calendar_update',
      expect.objectContaining({ eventId: 'evt_1', start: expect.any(String) })
    );
    expect(result.reply).toContain('Updated');
  });

  it('deletes through the approval-gated calendar tool', async () => {
    const calls: string[] = [];
    const execute = vi.fn(async (tool: string) => {
      calls.push(tool);

      if (tool === 'calendar_search') {
        return {
          success: true,
          content: JSON.stringify({
            ok: true,
            events: [{ id: 'evt_1', title: 'Meeting', when_label: 'Thu, 3 Dec, 6:00 pm' }],
          }),
        };
      }

      return {
        success: true,
        content: JSON.stringify({ ok: true, deleted: 'evt_1', title: 'Meeting' }),
      };
    });

    const result = await runLocalAgent(db, 1, 'Meeting cancel kar do', execute);

    expect(calls).toEqual(['calendar_search', 'calendar_delete']);
    expect(result.reply).toContain('Deleted');
  });

  it('passes a Hinglish recurrence phrase to the calendar tool', async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const execute = vi.fn(async (tool: string, args: Record<string, unknown>) => {
      calls.push({ tool, args });
      return {
        success: true,
        content: JSON.stringify({
          ok: true,
          event: { id: 'evt_1', title: args.title, when_label: 'Fri, 4 Dec, 5:00 pm' },
        }),
      };
    });

    const result = await runLocalAgent(
      db,
      1,
      'Meeting har hafte kal 5 baje set kar do',
      execute
    );

    expect(calls[0]).toMatchObject({
      tool: 'calendar_create',
      args: { title: 'Meeting', rrule: 'FREQ=WEEKLY' },
    });
    expect(result.reply).toContain('repeat');
  });

  it('does not treat a frequency word in a title as recurrence', async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const execute = vi.fn(async (tool: string, args: Record<string, unknown>) => {
      calls.push({ tool, args });
      return {
        success: true,
        content: JSON.stringify({
          ok: true,
          event: { id: 'evt_1', title: args.title, when_label: 'Fri, 4 Dec, 5:00 pm' },
        }),
      };
    });

    const result = await runLocalAgent(
      db,
      1,
      'Daily standup meeting kal 5 baje set kar do',
      execute
    );

    expect(calls[0]).toMatchObject({
      tool: 'calendar_create',
      args: { title: 'Daily standup meeting' },
    });
    expect(calls[0]?.args.rrule).toBeUndefined();
    expect(result.reply).not.toContain('repeat');
  });

  it('accepts a bare frequency word when paired with repeat', async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const execute = vi.fn(async (tool: string, args: Record<string, unknown>) => {
      calls.push({ tool, args });
      return {
        success: true,
        content: JSON.stringify({
          ok: true,
          event: { id: 'evt_1', title: args.title, when_label: 'Fri, 4 Dec, 5:00 pm' },
        }),
      };
    });

    await runLocalAgent(db, 1, 'Meeting kal 5 baje daily repeat set kar do', execute);

    expect(calls[0]).toMatchObject({
      tool: 'calendar_create',
      args: { title: 'Meeting', rrule: 'FREQ=DAILY' },
    });
  });

  it('sets a reminder from a Hinglish phrase', async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const execute = vi.fn(async (tool: string, args: Record<string, unknown>) => {
      calls.push({ tool, args });
      return {
        success: true,
        content: JSON.stringify({
          ok: true,
          event: { id: 'evt_1', title: args.title, when_label: 'Fri, 4 Dec, 5:00 pm' },
        }),
      };
    });

    const result = await runLocalAgent(
      db,
      1,
      'Meeting kal 5 baje, 30 minute pehle reminder set kar do',
      execute
    );

    expect(calls[0]).toMatchObject({
      tool: 'calendar_create',
      args: { title: 'Meeting', remind_minutes: 30 },
    });
    expect(result.reply).toContain('30 min pehle');
  });
});

describe('local calendar file actions', () => {
  let testDb: ReturnType<typeof openTestDatabase>;

  beforeEach(async () => {
    fileMocks.writes = [];
    testDb = openTestDatabase();
    await migrateDbIfNeeded(testDb, {
      loadLegacyPinnedPluginIds: async () => [],
    });
    await testDb.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (?, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      1,
      Date.now()
    );
  });

  afterEach(() => {
    testDb.close();
  });

  const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:standup-1
SUMMARY:Standup
DTSTART:20260301T090000Z
DTEND:20260301T091500Z
END:VEVENT
BEGIN:VEVENT
UID:launch-1
SUMMARY:Launch
DTSTART;VALUE=DATE:20260302
DTEND;VALUE=DATE:20260303
END:VEVENT
END:VCALENDAR`;

  it('imports an attached ICS file when the message is only the attachment', async () => {
    const result = await runLocalAgent(testDb, 1, '', undefined, false, [
      {
        name: 'team.ics',
        kind: 'document',
        mimeType: 'text/calendar',
        data: ICS,
      },
    ]);

    expect(result.reply).toContain('2 events import ho gaye');
    expect(result.verification).toMatchObject({ verified: true });
    expect(result.traces[0]).toContain('calendar_import_ics: 2 imported');

    const { events } = await searchCalendarEvents(testDb, 1, {
      from: Date.UTC(2026, 2, 1),
      to: Date.UTC(2026, 2, 4),
      limit: 10,
    });

    expect(events[0]).toMatchObject({ title: 'Standup', source: 'ics' });
    expect(events[1]).toMatchObject({ title: 'Launch', allDay: true });
  });

  it('imports when the user explicitly asks to add the calendar', async () => {
    const result = await runLocalAgent(
      testDb,
      1,
      'Ye calendar file import kar do',
      undefined,
      false,
      [
        {
          name: 'team.ics',
          kind: 'document',
          mimeType: 'application/octet-stream',
          data: ICS,
        },
      ]
    );

    expect(result.reply).toContain('2 events');
    expect(result.fileExports).toBeUndefined();
  });

  it('reports duplicates instead of importing twice', async () => {
    const attachment = {
      name: 'team.ics',
      kind: 'document' as const,
      mimeType: 'text/calendar',
      data: ICS,
    };

    await runLocalAgent(testDb, 1, '', undefined, false, [attachment]);
    const second = await runLocalAgent(testDb, 1, '', undefined, false, [attachment]);

    expect(second.reply).toContain('koi naya event import nahi hua');
    expect(second.reply).toContain('2 already present');
  });

  it('exports the calendar and returns a shareable file', async () => {
    await createCalendarEvent(testDb, 1, {
      title: 'Export me',
      startAt: Date.UTC(2026, 2, 1, 9, 0, 0),
      timezone: 'UTC',
    });

    const result = await runLocalAgent(
      testDb,
      1,
      'Calendar export kar do',
      undefined,
      false
    );

    expect(result.reply).toContain('1 events');
    expect(result.verification).toMatchObject({ verified: true });
    expect(result.fileExports).toHaveLength(1);
    expect(result.fileExports?.[0]).toMatchObject({
      mimeType: 'text/calendar',
    });
    expect(result.fileExports?.[0]?.fileName).toMatch(
      /^orbit-calendar-\d{4}-\d{2}-\d{2}\.ics$/
    );
    expect(fileMocks.writes[0]).toContain('SUMMARY:Export me');
  });

  it('explains when there is nothing to export', async () => {
    const result = await runLocalAgent(
      testDb,
      1,
      'ICS file banao',
      undefined,
      false
    );

    expect(result.reply).toContain('koi event nahi');
    expect(result.fileExports).toBeUndefined();
    expect(result.verification).toMatchObject({ verified: true });
  });

  it('ignores image attachments for calendar import', async () => {
    const result = await runLocalAgent(testDb, 1, 'hi', undefined, false, [
      {
        name: 'photo.png',
        kind: 'image',
        mimeType: 'image/png',
        data: 'aGVsbG8=',
      },
    ]);

    expect(result.reply).toContain('system mode');
    expect(fileMocks.writes).toEqual([]);
  });
});
