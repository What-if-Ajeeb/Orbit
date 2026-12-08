import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { cleanupLegacyGoogleCalendar } from '@/platform/connections/legacy-calendar-cleanup';

type TestDb = ReturnType<typeof openTestDatabase>;

const mocks = vi.hoisted(() => ({
  revoke: vi.fn(async () => ({ revoked: true })),
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
}));

vi.mock('@/platform/connections/google', () => ({
  removeLegacyGoogleCalendarConnection: mocks.revoke,
}));

function memoryMarker() {
  let value: string | null = null;

  return {
    get: vi.fn(async () => value),
    set: vi.fn(async (next: string) => {
      value = next;
    }),
  };
}

describe('legacy Google Calendar cleanup', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      Date.now()
    );
    await db.runAsync(
      `INSERT INTO monitor_items (fingerprint, user_id, source, kind, first_seen_at)
       VALUES ('calendar:old:event', 1, 'calendar', 'event', 1),
              ('gmail:thread:unread', 1, 'gmail', 'unread', 1)`
    );
    await db.runAsync(
      `INSERT INTO monitor_source_status (user_id, source, state, detail, checked_at)
       VALUES (1, 'calendar', 'ready', 'old Google Calendar', 1),
              (1, 'gmail', 'ready', 'Gmail', 1)`
    );
    mocks.revoke.mockClear();
  });

  afterEach(() => {
    db.close();
  });

  it('revokes and deletes the old calendar token, then clears only calendar cache rows', async () => {
    const marker = memoryMarker();

    await cleanupLegacyGoogleCalendar(db, { revoke: mocks.revoke, marker });

    expect(mocks.revoke).toHaveBeenCalledWith(1);
    expect(
      await db.getAllAsync<{ fingerprint: string; source: string }>(
        'SELECT fingerprint, source FROM monitor_items ORDER BY fingerprint'
      )
    ).toEqual([{ fingerprint: 'gmail:thread:unread', source: 'gmail' }]);
    expect(
      await db.getAllAsync<{ source: string }>(
        'SELECT source FROM monitor_source_status ORDER BY source'
      )
    ).toEqual([{ source: 'gmail' }]);
    expect(marker.set).toHaveBeenCalledWith('done');
  });

  it('is idempotent and does not revoke again once the marker is set', async () => {
    const marker = memoryMarker();

    await cleanupLegacyGoogleCalendar(db, { revoke: mocks.revoke, marker });
    await cleanupLegacyGoogleCalendar(db, { revoke: mocks.revoke, marker });

    expect(mocks.revoke).toHaveBeenCalledTimes(1);
  });

  it('does not mark cleanup done when the cache cannot be cleared', async () => {
    const marker = memoryMarker();
    await db.execAsync(`
      CREATE TRIGGER block_monitor_delete
      BEFORE DELETE ON monitor_items
      BEGIN
        SELECT RAISE(ABORT, 'simulated lock');
      END;
    `);

    await cleanupLegacyGoogleCalendar(db, { revoke: mocks.revoke, marker });

    expect(marker.set).not.toHaveBeenCalled();
  });
});
