import { describe, expect, it, vi } from 'vitest';

import type { SQLiteDatabase } from 'expo-sqlite';

import { runLocalAgent } from './local-agent';
import { ORBIT_SHORT_GREETING } from '../orbit-greeting';

vi.mock('../notifications', () => ({
  cancelTaskReminder: vi.fn(async () => undefined),
  requestNotificationPermission: vi.fn(async () => true),
  scheduleTaskReminder: vi.fn(async () => undefined),
}));

vi.mock('../buddy/rewards', () => ({
  rewardTaskComplete: vi.fn(async () => undefined),
}));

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
