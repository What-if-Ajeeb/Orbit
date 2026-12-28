import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import {
  buildLegacyChannelSeeds,
  migratePinnedPluginsToChannels,
} from '@/platform/database/migrations/channel-migration';

type TestDb = ReturnType<typeof openTestDatabase>;

async function seedUser(db: TestDb, id: number, name: string) {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, 'hash', 'salt', ?)`,
    id,
    name,
    `user${id}@example.com`,
    Date.now()
  );
}

async function seedPlugin(db: TestDb, pluginId: string, name: string) {
  await db.runAsync(
    `INSERT INTO plugin_records
       (plugin_id, name, version, manifest, trust_level, source, status, enabled, installed_at, updated_at)
     VALUES (?, ?, '1.0.0', '{}', 'trusted', 'bundled', 'enabled', 1, 1, 1)`,
    pluginId,
    name
  );
}

async function setVersion(db: TestDb, version: number) {
  await db.execAsync(`PRAGMA user_version = ${version}`);
}

async function readVersion(db: TestDb) {
  return (await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))
    ?.user_version;
}

describe('legacy pinned plugin migration', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  });

  afterEach(() => {
    db.close();
  });

  it('builds ordered, deduplicated, unique channel names', () => {
    const seeds = buildLegacyChannelSeeds(
      ['calendar', 'mail', 'calendar', 'daily-notes'],
      new Map([
        ['calendar', 'Calendar'],
        ['mail', 'Calendar'],
      ])
    );

    expect(seeds).toEqual([
      { pluginId: 'calendar', name: 'Calendar' },
      { pluginId: 'mail', name: 'Calendar (2)' },
      { pluginId: 'daily-notes', name: 'Daily notes' },
    ]);
  });

  it('caps migrated channels at the channel limit', () => {
    const pins = Array.from({ length: 30 }, (_, index) => `plugin-${index}`);
    expect(buildLegacyChannelSeeds(pins, new Map())).toHaveLength(20);
  });

  it('migrates pins once for every user and preserves group order', async () => {
    await seedUser(db, 1, 'Ajeeb');
    await seedUser(db, 2, 'Other');
    await seedPlugin(db, 'calendar', 'Calendar');
    await seedPlugin(db, 'mail', 'Mail');

    await setVersion(db, 21);
    await migrateDbIfNeeded(db, {
      loadLegacyPinnedPluginIds: async () => ['mail', 'calendar'],
      now: () => 1234,
    });

    const channels = await db.getAllAsync<{
      user_id: number;
      name: string;
      position: number;
      plugin_id: string;
    }>('SELECT user_id, name, position, plugin_id FROM channels ORDER BY user_id, position');

    expect(channels).toEqual([
      { user_id: 1, name: 'Mail', position: 0, plugin_id: 'mail' },
      { user_id: 1, name: 'Calendar', position: 1, plugin_id: 'calendar' },
      { user_id: 2, name: 'Mail', position: 0, plugin_id: 'mail' },
      { user_id: 2, name: 'Calendar', position: 1, plugin_id: 'calendar' },
    ]);
    expect(await readVersion(db)).toBe(34);

    await migratePinnedPluginsToChannels(db, {
      pinnedPluginIds: ['mail', 'calendar'],
      now: 5678,
    });
    expect(
      await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM channels')
    ).toEqual({ count: 4 });
  });

  it('rolls back every insert when migration fails and keeps the version untouched', async () => {
    await seedUser(db, 1, 'Ajeeb');
    await seedPlugin(db, 'calendar', 'Calendar');
    await setVersion(db, 21);

    await db.execAsync(`
      CREATE TRIGGER fail_channel_insert
      BEFORE INSERT ON channels
      BEGIN
        SELECT RAISE(ABORT, 'simulated channel failure');
      END;
    `);

    await expect(
      migrateDbIfNeeded(db, {
        loadLegacyPinnedPluginIds: async () => ['calendar'],
        now: () => 1234,
      })
    ).rejects.toThrow(/simulated channel failure/);

    expect(await readVersion(db)).toBe(21);
    expect(
      await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM channels')
    ).toEqual({ count: 0 });

    await db.execAsync('DROP TRIGGER fail_channel_insert;');
    await migrateDbIfNeeded(db, {
      loadLegacyPinnedPluginIds: async () => ['calendar'],
      now: () => 1234,
    });

    expect(await readVersion(db)).toBe(34);
    expect(
      await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM channels')
    ).toEqual({ count: 1 });
  });

  it('adds icon and purpose on a v26 database without losing channels', async () => {
    const legacy = openTestDatabase();

    try {
      await legacy.execAsync(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE channels (
          id TEXT PRIMARY KEY NOT NULL,
          user_id INTEGER NOT NULL,
          name TEXT NOT NULL COLLATE NOCASE,
          plugin_id TEXT,
          position INTEGER NOT NULL DEFAULT 0,
          muted INTEGER NOT NULL DEFAULT 0,
          last_read_at INTEGER,
          archived_at INTEGER,
          created_at INTEGER NOT NULL
        );

        INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
        VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', 1);

        INSERT INTO channels (id, user_id, name, plugin_id, position, created_at)
        VALUES ('ch_legacy', 1, 'Mail', 'mail', 0, 2);

        CREATE TABLE conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          agent_id TEXT,
          channel_id TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          conversation_id INTEGER,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          meta TEXT,
          created_at INTEGER NOT NULL,
          turn_key TEXT
        );

        CREATE TABLE events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          type TEXT NOT NULL,
          payload TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          sequence_number INTEGER NOT NULL
        );

        CREATE TABLE sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        );

        PRAGMA user_version = 26;
      `);

      await migrateDbIfNeeded(legacy, { loadLegacyPinnedPluginIds: async () => [] });

      expect(await readVersion(legacy as TestDb)).toBe(34);
      expect(
        await legacy.getFirstAsync(
          "SELECT name, plugin_id, icon, purpose FROM channels WHERE id = 'ch_legacy'"
        )
      ).toEqual({
        name: 'Mail',
        plugin_id: 'mail',
        icon: null,
        purpose: null,
      });
    } finally {
      legacy.close();
    }
  });

  it('leaves channels empty when there is no legacy pin data', async () => {
    await seedUser(db, 1, 'Ajeeb');
    await setVersion(db, 21);
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });

    expect(
      await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM channels')
    ).toEqual({ count: 0 });
  });
});
