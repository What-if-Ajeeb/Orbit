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
