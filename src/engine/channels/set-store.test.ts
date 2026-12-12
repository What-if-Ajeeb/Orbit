import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { getChannelStore } from '@/engine/channels/store';
import {
  MAX_SETS,
  RESERVED_CHANNEL_SET_NAME,
  ChannelError,
} from '@/engine/channels/types';

type TestDb = ReturnType<typeof openTestDatabase>;

async function seedUser(db: TestDb, id = 1, name = 'Ajeeb') {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, 'hash', 'salt', ?)`,
    id,
    name,
    `user${id}@example.com`,
    Date.now()
  );
}

function migrate(db: TestDb) {
  return migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
}

async function readVersion(db: TestDb): Promise<number | undefined> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version;
}

describe('SQLite channel sets', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrate(db);
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('migrates a fresh database to v30 with the channel set schema', async () => {
    expect(await readVersion(db)).toBe(30);

    const setColumns = (
      await db.getAllAsync<{ name: string }>('PRAGMA table_info(channel_sets)')
    ).map((column) => column.name);
    expect(setColumns).toEqual([
      'id',
      'user_id',
      'name',
      'icon',
      'position',
      'created_at',
      'archived_at',
    ]);

    const channelColumns = (
      await db.getAllAsync<{ name: string }>('PRAGMA table_info(channels)')
    ).map((column) => column.name);
    expect(channelColumns).toContain('set_id');

    const indexes = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'index'
         AND name IN ('idx_channel_sets_user_archived_position', 'idx_channels_user_set')
       ORDER BY name`
    );
    expect(indexes.map((index) => index.name)).toEqual([
      'idx_channel_sets_user_archived_position',
      'idx_channels_user_set',
    ]);
  });

  it('upgrades a v29 database without losing channels, conversations or messages', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Design' });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);

    await db.runAsync(
      `INSERT INTO messages (user_id, conversation_id, role, content, created_at)
       VALUES (1, ?, 'user', 'Hello', ?)`,
      conversationId,
      Date.now()
    );

    // Rebuild the v29 shape: no channel_sets table and no channels.set_id.
    await db.execAsync(`
      DROP INDEX IF EXISTS idx_channels_user_set;
      ALTER TABLE channels DROP COLUMN set_id;
      DROP TABLE channel_sets;
      PRAGMA user_version = 29;
    `);
    expect(await readVersion(db)).toBe(29);

    await migrate(db);

    expect(await readVersion(db)).toBe(30);
    expect(
      await db.getFirstAsync('SELECT id, name, set_id FROM channels WHERE id = ?', channel.id)
    ).toEqual({ id: channel.id, name: 'Design', set_id: null });
    expect(
      await db.getFirstAsync('SELECT id, channel_id FROM conversations WHERE id = ?', conversationId)
    ).toEqual({ id: conversationId, channel_id: channel.id });
    expect(
      await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM messages WHERE conversation_id = ?',
        conversationId
      )
    ).toEqual({ count: 1 });

    const set = await store.createSet(1, { name: 'Work' });
    expect((await store.assignChannelToSet(1, channel.id, set.id)).setId).toBe(set.id);
  });

  it('creates, lists, renames and archives sets', async () => {
    const store = getChannelStore(db);
    const work = await store.createSet(1, { name: '  Work  ', icon: 'briefcase-outline' });
    const personal = await store.createSet(1, { name: 'Personal' });

    expect(work).toMatchObject({
      name: 'Work',
      icon: 'briefcase-outline',
      position: 0,
      archivedAt: null,
    });
    expect(personal.position).toBe(1);
    expect((await store.listSets(1)).map((set) => set.name)).toEqual(['Work', 'Personal']);

    const renamed = await store.renameSet(1, work.id, 'Job');
    expect(renamed.name).toBe('Job');

    const channel = await store.createChannel(1, { name: 'Inbox' });
    await store.assignChannelToSet(1, channel.id, personal.id);
    await store.archiveSet(1, personal.id);

    expect((await store.listSets(1)).map((set) => set.name)).toEqual(['Job']);
    expect(
      (await store.listSets(1, { includeArchived: true })).find(
        (set) => set.id === personal.id
      )?.archivedAt
    ).toEqual(expect.any(Number));
    expect((await store.listChannels(1))[0].setId).toBe(personal.id);
  });

  it(`enforces the ${MAX_SETS}-set limit`, async () => {
    const store = getChannelStore(db);

    for (let index = 0; index < MAX_SETS; index += 1) {
      await store.createSet(1, { name: `Set ${index}` });
    }

    await expect(store.createSet(1, { name: 'One too many' })).rejects.toBeInstanceOf(
      ChannelError
    );
    await expect(store.createSet(1, { name: 'One too many' })).rejects.toMatchObject({
      code: 'set-limit-reached',
    });

    const [first] = await store.listSets(1);
    await store.archiveSet(1, first.id);

    await expect(store.createSet(1, { name: 'Room again' })).resolves.toMatchObject({
      name: 'Room again',
    });
  });

  it('requires unique case-insensitive names and reserves Everything', async () => {
    const store = getChannelStore(db);
    await store.createSet(1, { name: 'Work' });

    await expect(store.createSet(1, { name: ' work ' })).rejects.toMatchObject({
      code: 'name-taken',
    });
    await expect(
      store.createSet(1, { name: RESERVED_CHANNEL_SET_NAME })
    ).rejects.toMatchObject({ code: 'reserved-name' });
    await expect(store.createSet(1, { name: 'everything' })).rejects.toMatchObject({
      code: 'reserved-name',
    });
    await expect(store.createSet(1, { name: '   ' })).rejects.toMatchObject({
      code: 'invalid-name',
    });
    await expect(store.createSet(1, { name: 'x'.repeat(41) })).rejects.toMatchObject({
      code: 'invalid-name',
    });

    const [work] = await store.listSets(1);
    await expect(store.renameSet(1, work.id, 'EVERYTHING')).rejects.toMatchObject({
      code: 'reserved-name',
    });
    await expect(store.renameSet(1, work.id, 'work')).resolves.toMatchObject({
      name: 'work',
    });

    await seedUser(db, 2, 'Other');
    await expect(store.createSet(2, { name: 'Work' })).resolves.toMatchObject({
      name: 'Work',
    });
  });

  it('deletes a set by moving its channels to ungrouped', async () => {
    const store = getChannelStore(db);
    const set = await store.createSet(1, { name: 'Work' });
    const channel = await store.createChannel(1, { name: 'Design' });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);

    await db.runAsync(
      `INSERT INTO messages (user_id, conversation_id, role, content, created_at)
       VALUES (1, ?, 'user', 'Hi', ?)`,
      conversationId,
      Date.now()
    );
    await store.assignChannelToSet(1, channel.id, set.id);

    await store.deleteSet(1, set.id);

    expect(await store.listSets(1, { includeArchived: true })).toEqual([]);
    expect(await store.getChannel(1, channel.id)).toMatchObject({
      id: channel.id,
      setId: null,
    });
    expect(
      await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM conversations WHERE id = ?',
        conversationId
      )
    ).toEqual({ id: conversationId });
    expect(
      await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM messages WHERE conversation_id = ?',
        conversationId
      )
    ).toEqual({ count: 1 });

    await expect(store.deleteSet(1, set.id)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('assigns and unassigns channels with cross-user isolation', async () => {
    const store = getChannelStore(db);
    const mine = await store.createChannel(1, { name: 'Design' });
    const mySet = await store.createSet(1, { name: 'Work' });

    await seedUser(db, 2, 'Other');
    const theirChannel = await store.createChannel(2, { name: 'Design' });
    const theirSet = await store.createSet(2, { name: 'Work' });

    expect((await store.assignChannelToSet(1, mine.id, mySet.id)).setId).toBe(mySet.id);
    expect((await store.listChannels(1))[0].setId).toBe(mySet.id);
    expect((await store.listChannels(2))[0].setId).toBeNull();

    await expect(
      store.assignChannelToSet(1, mine.id, theirSet.id)
    ).rejects.toMatchObject({ code: 'not-found' });
    await expect(
      store.assignChannelToSet(1, theirChannel.id, mySet.id)
    ).rejects.toMatchObject({ code: 'not-found' });
    await expect(
      store.assignChannelToSet(1, 'ch_missing', mySet.id)
    ).rejects.toMatchObject({ code: 'not-found' });

    expect((await store.assignChannelToSet(1, mine.id, null)).setId).toBeNull();

    await expect(store.renameSet(1, theirSet.id, 'Stolen')).rejects.toMatchObject({
      code: 'not-found',
    });
    await expect(store.archiveSet(1, theirSet.id)).rejects.toMatchObject({
      code: 'not-found',
    });
    await expect(store.deleteSet(1, theirSet.id)).rejects.toMatchObject({
      code: 'not-found',
    });
    expect((await store.listSets(2)).map((set) => set.name)).toEqual(['Work']);
  });

  it('persists set membership through updateChannel inside one transaction', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Design', purpose: 'UI work.' });
    const work = await store.createSet(1, { name: 'Work' });

    const assigned = await store.updateChannel(1, channel.id, { setId: work.id });
    expect(assigned).toMatchObject({
      id: channel.id,
      setId: work.id,
      name: 'Design',
      purpose: 'UI work.',
    });
    expect((await store.getChannel(1, channel.id))?.setId).toBe(work.id);

    // A later partial edit keeps membership.
    const renamed = await store.updateChannel(1, channel.id, { name: 'Product' });
    expect(renamed.setId).toBe(work.id);

    await seedUser(db, 2, 'Other');
    const theirSet = await store.createSet(2, { name: 'Theirs' });
    const theirChannel = await store.createChannel(2, { name: 'Design' });

    // A foreign set fails the whole edit, including the name change beside it.
    await expect(
      store.updateChannel(1, channel.id, { name: 'Stolen', setId: theirSet.id })
    ).rejects.toMatchObject({ code: 'not-found' });
    expect(await store.getChannel(1, channel.id)).toMatchObject({
      name: 'Product',
      setId: work.id,
    });

    // The channel is user-scoped too.
    await expect(
      store.updateChannel(2, channel.id, { setId: theirSet.id })
    ).rejects.toMatchObject({ code: 'not-found' });

    const unassigned = await store.updateChannel(1, channel.id, { setId: null });
    expect(unassigned.setId).toBeNull();
    expect((await store.assignChannelToSet(1, channel.id, work.id)).setId).toBe(work.id);
    expect((await store.getChannel(2, theirChannel.id))?.setId).toBeNull();
  });

  it('reorders sets and ignores stale or foreign ids', async () => {
    const store = getChannelStore(db);
    const first = await store.createSet(1, { name: 'First' });
    const second = await store.createSet(1, { name: 'Second' });
    const third = await store.createSet(1, { name: 'Third' });

    let sets = await store.reorderSets(1, [third.id, first.id]);
    expect(sets.map((set) => set.id)).toEqual([third.id, first.id, second.id]);
    expect(sets.map((set) => set.position)).toEqual([0, 1, 2]);

    await seedUser(db, 2, 'Other');
    const theirSet = await store.createSet(2, { name: 'Theirs' });

    sets = await store.reorderSets(1, [theirSet.id, second.id, 'stale']);
    expect(sets.map((set) => set.id)).toEqual([second.id, third.id, first.id]);
    expect((await store.listSets(2))[0].position).toBe(0);
  });
});
