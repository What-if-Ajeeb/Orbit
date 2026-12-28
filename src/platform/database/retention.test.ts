import { afterEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import {
  applyEventRetentionForUser,
  DEFAULT_EVENT_RETENTION_DAYS,
  eventRetentionLabel,
  getEventRetentionDays,
  runRetentionCleanup,
  setEventRetentionDays,
} from '@/platform/database/retention';
import { openTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

let db: TestDatabase | null = null;
const DAY = 24 * 60 * 60 * 1000;
const NOW = 2_000_000_000_000;

afterEach(() => {
  db?.close();
  db = null;
});

async function setup(): Promise<TestDatabase> {
  db = openTestDatabase();
  await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (1, 'A', 'a@example.com', 'h', 's', 1), (2, 'B', 'b@example.com', 'h', 's', 1)`
  );
  return db;
}

async function seedEvent(
  target: TestDatabase,
  userId: number,
  createdAt: number
): Promise<void> {
  const conversation = await target.runAsync(
    `INSERT INTO conversations (user_id, title, created_at, updated_at)
     VALUES (?, 'c', ?, ?)`,
    userId,
    createdAt,
    createdAt
  );
  await target.runAsync(
    `INSERT INTO events (conversation_id, user_id, type, payload, created_at, sequence_number)
     VALUES (?, ?, 'test', '{}', ?, 1)`,
    conversation.lastInsertRowId,
    userId,
    createdAt
  );
}

describe('activity retention settings', () => {
  it('defaults to 30 days and persists validated values per account', async () => {
    const target = await setup();

    expect(await getEventRetentionDays(target, 1)).toBe(DEFAULT_EVENT_RETENTION_DAYS);
    expect(await setEventRetentionDays(target, 1, 90)).toBe(90);
    expect(await getEventRetentionDays(target, 1)).toBe(90);
    expect(await getEventRetentionDays(target, 2)).toBe(30);

    await expect(
      setEventRetentionDays(target, 1, 45 as unknown as 30)
    ).rejects.toThrow(/Unsupported/);
    expect(eventRetentionLabel(90)).toBe('90 days');
    expect(eventRetentionLabel(0)).toBe('Keep forever');
  });

  it('prunes only events outside one account retention window', async () => {
    const target = await setup();
    await seedEvent(target, 1, NOW - 40 * DAY);
    await seedEvent(target, 1, NOW - 5 * DAY);
    await seedEvent(target, 2, NOW - 40 * DAY);

    await setEventRetentionDays(target, 1, 30);
    expect(await applyEventRetentionForUser(target, 1, undefined, NOW)).toBe(1);

    const rows = await target.getAllAsync<{ user_id: number }>(
      'SELECT user_id FROM events ORDER BY user_id'
    );
    expect(rows).toEqual([{ user_id: 1 }, { user_id: 2 }]);
    expect(await applyEventRetentionForUser(target, 1, 0, NOW)).toBe(0);
  });

  it('applies per-account policy on startup and honours keep-forever', async () => {
    const target = await setup();
    await seedEvent(target, 1, NOW - 200 * DAY);
    await seedEvent(target, 2, NOW - 200 * DAY);
    await setEventRetentionDays(target, 1, 365);
    await setEventRetentionDays(target, 2, 0);

    expect(await runRetentionCleanup(target, NOW)).toBe(0);

    await setEventRetentionDays(target, 1, 7);
    expect(await runRetentionCleanup(target, NOW)).toBe(1);

    const remaining = await target.getAllAsync<{ user_id: number }>(
      'SELECT user_id FROM events'
    );
    expect(remaining).toEqual([{ user_id: 2 }]);
  });
});
