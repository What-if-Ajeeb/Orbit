import { afterEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import {
  checkDatabaseIntegrity,
  compactDatabase,
  getDatabaseStats,
  optimizeDatabase,
  pruneEventsOlderThan,
  pruneExpiredSessions,
} from '@/platform/database/maintenance';
import { openTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

let db: TestDatabase | null = null;

function open(): TestDatabase {
  db = openTestDatabase();
  return db;
}

afterEach(() => {
  db?.close();
  db = null;
});

async function migrate(target: TestDatabase): Promise<void> {
  await migrateDbIfNeeded(target, { loadLegacyPinnedPluginIds: async () => [] });
}

async function seedUser(target: TestDatabase, id: number): Promise<void> {
  await target.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, 'hash', 'salt', ?)`,
    id,
    `User ${id}`,
    `user${id}@example.com`,
    Date.now()
  );
}

describe('database connection and v33 migration', () => {
  it('applies connection pragmas on every open and creates the v32 schema', async () => {
    const target = open();
    await migrate(target);

    const version = await target.getFirstAsync<{ user_version: number }>(
      'PRAGMA user_version'
    );
    const foreignKeys = await target.getFirstAsync<{ foreign_keys: number }>(
      'PRAGMA foreign_keys'
    );
    const busyTimeout = await target.getFirstAsync<{ timeout: number }>(
      'PRAGMA busy_timeout'
    );

    expect(version?.user_version).toBe(34);
    expect(foreignKeys?.foreign_keys).toBe(1);
    expect(busyTimeout?.timeout).toBe(5000);

    const tables = await target.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'table' AND name IN ('local_saf_grants', 'outbound_holds')
       ORDER BY name`
    );
    expect(tables.map((row) => row.name)).toEqual([
      'local_saf_grants',
      'outbound_holds',
    ]);

    const indexes = await target.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'index'
         AND name IN ('idx_events_user_created', 'idx_sessions_token_hash')`
    );
    expect(indexes.map((row) => row.name)).toEqual(['idx_events_user_created']);
  });

  it('enforces foreign keys and keeps conversation message counts in sync', async () => {
    const target = open();
    await migrate(target);
    await seedUser(target, 1);

    await expect(
      target.runAsync(
        `INSERT INTO conversations (user_id, title, created_at, updated_at)
         VALUES (999, 'orphan', ?, ?)`,
        Date.now(),
        Date.now()
      )
    ).rejects.toThrow(/FOREIGN KEY/);

    const first = await target.runAsync(
      `INSERT INTO conversations (user_id, title, created_at, updated_at)
       VALUES (1, 'Counting', ?, ?)`,
      Date.now(),
      Date.now()
    );
    const second = await target.runAsync(
      `INSERT INTO conversations (user_id, title, created_at, updated_at)
       VALUES (1, 'Target', ?, ?)`,
      Date.now(),
      Date.now()
    );

    const count = async (id: number) =>
      (
        await target.getFirstAsync<{ message_count: number }>(
          'SELECT message_count FROM conversations WHERE id = ?',
          id
        )
      )?.message_count;

    const firstMessage = await target.runAsync(
      `INSERT INTO messages (user_id, conversation_id, role, content, created_at)
       VALUES (1, ?, 'user', 'one', ?)`,
      first.lastInsertRowId,
      Date.now()
    );
    await target.runAsync(
      `INSERT INTO messages (user_id, conversation_id, role, content, created_at)
       VALUES (1, ?, 'assistant', 'two', ?)`,
      first.lastInsertRowId,
      Date.now()
    );

    expect(await count(first.lastInsertRowId)).toBe(2);

    await target.runAsync(
      'UPDATE messages SET conversation_id = ? WHERE id = ?',
      second.lastInsertRowId,
      firstMessage.lastInsertRowId
    );
    expect(await count(first.lastInsertRowId)).toBe(1);
    expect(await count(second.lastInsertRowId)).toBe(1);

    await target.runAsync('DELETE FROM messages WHERE id = ?', firstMessage.lastInsertRowId);
    expect(await count(second.lastInsertRowId)).toBe(0);
  });

  it('repairs orphan rows and backfills counts when upgrading from v31', async () => {
    const target = open();
    await target.execAsync('PRAGMA foreign_keys = OFF;');

    await target.execAsync(`
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        title TEXT NOT NULL,
        agent_id TEXT,
        channel_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE TABLE messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        meta TEXT,
        created_at INTEGER NOT NULL,
        turn_key TEXT,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
      );

      CREATE TABLE events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        sequence_number INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE TABLE sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );

      CREATE INDEX idx_sessions_token_hash ON sessions (token_hash);
      CREATE INDEX idx_sessions_user_id ON sessions (user_id);

      INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
      VALUES (1, 'Valid', 'valid@example.com', 'h', 's', 1),
             (2, 'Second', 'second@example.com', 'h', 's', 1);

      INSERT INTO conversations (id, user_id, title, created_at, updated_at)
      VALUES (1, 1, 'Keep', 1, 1),
             (2, 999, 'Orphaned owner', 1, 1);

      INSERT INTO messages (id, user_id, conversation_id, role, content, created_at)
      VALUES (1, 1, 1, 'user', 'keep me', 1),
             (2, 1, 2, 'user', 'cascade candidate', 1),
             (3, 2, 999, 'user', 'orphan message', 1);

      INSERT INTO events (id, conversation_id, user_id, type, payload, created_at, sequence_number)
      VALUES (1, 1, 1, 'tool_call', '{}', 1, 1),
             (2, 999, 1, 'tool_call', '{}', 1, 2),
             (3, 1, 999, 'tool_call', '{}', 1, 3);

      INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at)
      VALUES (1, 1, 'valid-token', 1, 9999999999999),
             (2, 999, 'orphan-token', 1, 9999999999999);

      PRAGMA user_version = 31;
    `);

    await migrate(target);

    expect(
      (
        await target.getFirstAsync<{ user_version: number }>('PRAGMA user_version')
      )?.user_version
    ).toBe(34);

    expect(
      await target.getAllAsync<{ id: number }>('SELECT id FROM conversations ORDER BY id')
    ).toEqual([{ id: 1 }]);
    expect(
      await target.getAllAsync<{ id: number }>('SELECT id FROM messages ORDER BY id')
    ).toEqual([{ id: 1 }]);
    expect(
      await target.getAllAsync<{ id: number }>('SELECT id FROM events ORDER BY id')
    ).toEqual([{ id: 1 }]);
    expect(
      await target.getAllAsync<{ id: number }>('SELECT id FROM sessions ORDER BY id')
    ).toEqual([{ id: 1 }]);

    expect(
      (
        await target.getFirstAsync<{ message_count: number }>(
          'SELECT message_count FROM conversations WHERE id = 1'
        )
      )?.message_count
    ).toBe(1);

    const dropped = await target.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_sessions_token_hash'"
    );
    expect(dropped).toEqual([]);
  });
});

describe('database maintenance', () => {
  it('reports stats, prunes expired rows, checks integrity and compacts', async () => {
    const target = open();
    await migrate(target);
    await seedUser(target, 1);

    const now = Date.now();
    const conversation = await target.runAsync(
      `INSERT INTO conversations (user_id, title, created_at, updated_at)
       VALUES (1, 'Stats', ?, ?)`,
      now,
      now
    );

    for (let index = 0; index < 3; index += 1) {
      await target.runAsync(
        `INSERT INTO messages (user_id, conversation_id, role, content, created_at)
         VALUES (1, ?, 'user', ?, ?)`,
        conversation.lastInsertRowId,
        `message ${index}`,
        now + index
      );
    }

    await target.runAsync(
      `INSERT INTO events (conversation_id, user_id, type, payload, created_at, sequence_number)
       VALUES (?, 1, 'tool_call', '{}', ?, 1)`,
      conversation.lastInsertRowId,
      now - 40 * 24 * 60 * 60 * 1000
    );
    await target.runAsync(
      `INSERT INTO events (conversation_id, user_id, type, payload, created_at, sequence_number)
       VALUES (?, 1, 'tool_call', '{}', ?, 2)`,
      conversation.lastInsertRowId,
      now
    );

    await target.runAsync(
      `INSERT INTO sessions (user_id, token_hash, created_at, expires_at)
       VALUES (1, 'expired', ?, ?), (1, 'active', ?, ?)`,
      now - 1000,
      now - 1,
      now,
      now + 60_000
    );

    const stats = await getDatabaseStats(target, 1, now);
    expect(stats.userVersion).toBe(34);
    expect(stats.sizeBytes).toBeGreaterThan(0);
    expect(stats.freeBytes).toBeGreaterThanOrEqual(0);
    expect(stats.conversations).toBe(1);
    expect(stats.messages).toBe(3);
    expect(stats.events).toBe(2);
    expect(stats.activeSessions).toBe(1);

    expect(await pruneExpiredSessions(target, now)).toBe(1);
    expect(await pruneEventsOlderThan(target, 30 * 24 * 60 * 60 * 1000, now)).toBe(1);

    const afterPrune = await getDatabaseStats(target, 1, now);
    expect(afterPrune.events).toBe(1);
    expect(afterPrune.activeSessions).toBe(1);

    expect(await checkDatabaseIntegrity(target)).toEqual({ ok: true, detail: 'ok' });
    await optimizeDatabase(target);
    const compacted = await compactDatabase(target);
    expect(compacted.freedBytes).toBeGreaterThanOrEqual(0);
  });
});
