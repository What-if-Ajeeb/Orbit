import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { getChannelStore } from '@/engine/channels/store';
import {
  CHANNEL_PURPOSE_MAX_LENGTH,
  ChannelError,
  MAX_CHANNELS,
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

async function insertAssistantMessage(
  db: TestDb,
  userId: number,
  conversationId: number,
  createdAt: number,
  meta: string | null = null
) {
  await db.runAsync(
    `INSERT INTO messages (user_id, conversation_id, role, content, meta, created_at)
     VALUES (?, ?, 'assistant', 'Hello', ?, ?)`,
    userId,
    conversationId,
    meta,
    createdAt
  );
}

async function insertPlainConversation(db: TestDb, userId: number, title = 'Saved chat') {
  const now = Date.now();
  const result = await db.runAsync(
    `INSERT INTO conversations (user_id, title, agent_id, channel_id, created_at, updated_at)
     VALUES (?, ?, 'master', NULL, ?, ?)`,
    userId,
    title,
    now,
    now
  );
  return result.lastInsertRowId;
}

describe('SQLite channel store', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('creates channels in stable order and keeps names unique per user', async () => {
    const store = getChannelStore(db);

    const design = await store.createChannel(1, { name: '  Design  ' });
    const research = await store.createChannel(1, { name: 'Research' });

    expect(design.name).toBe('Design');
    expect(design.position).toBe(0);
    expect(research.position).toBe(1);
    expect((await store.listChannels(1)).map((channel) => channel.name)).toEqual([
      'Design',
      'Research',
    ]);

    await expect(store.createChannel(1, { name: 'design' })).rejects.toMatchObject({
      code: 'name-taken',
    });
    await expect(store.createChannel(1, { name: '   ' })).rejects.toMatchObject({
      code: 'invalid-name',
    });

    await seedUser(db, 2, 'Other');
    await expect(store.createChannel(2, { name: 'Design' })).resolves.toMatchObject({
      name: 'Design',
    });
  });

  it('renames, mutes and archives without deleting the conversation', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Design' });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);

    const renamed = await store.renameChannel(1, channel.id, 'Product design');
    expect(renamed.name).toBe('Product design');
    expect(
      await db.getFirstAsync<{ title: string }>(
        'SELECT title FROM conversations WHERE id = ?',
        conversationId
      )
    ).toEqual({ title: 'Product design' });

    const muted = await store.setChannelMuted(1, channel.id, true);
    expect(muted.muted).toBe(true);

    await insertAssistantMessage(db, 1, conversationId, Date.now());
    expect((await store.listChannels(1))[0].unread).toBe(false);

    await store.archiveChannel(1, channel.id);
    expect(await store.listChannels(1)).toEqual([]);
    expect((await store.listChannels(1, { includeArchived: true }))[0]).toMatchObject({
      id: channel.id,
      archivedAt: expect.any(Number),
    });
    expect(
      await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM conversations WHERE id = ?',
        conversationId
      )
    ).toEqual({ id: conversationId });
  });

  it('stores, edits and clears an icon and purpose', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, {
      name: 'Inbox',
      icon: 'mail-outline',
      purpose: '  Keep the inbox under control.  ',
    });

    expect(channel.icon).toBeNull();
    expect(channel.purpose).toBe('Keep the inbox under control.');

    const created = await store.createChannel(1, {
      name: 'Launch',
      icon: 'rocket-outline',
      purpose: 'x'.repeat(400),
    });

    expect(created.icon).toBe('rocket-outline');
    expect(created.purpose).toHaveLength(CHANNEL_PURPOSE_MAX_LENGTH);

    const edited = await store.updateChannel(1, created.id, {
      icon: 'sparkles-outline',
      purpose: 'Ship the beta by Friday.',
    });

    expect(edited).toMatchObject({
      name: 'Launch',
      icon: 'sparkles-outline',
      purpose: 'Ship the beta by Friday.',
    });

    const cleared = await store.updateChannel(1, created.id, {
      icon: null,
      purpose: '   ',
    });

    expect(cleared.icon).toBeNull();
    expect(cleared.purpose).toBeNull();
    expect(cleared.name).toBe('Launch');
  });

  it('stores the strict bound-plugin flag separately from other edits', async () => {
    const store = getChannelStore(db);
    const strict = await store.createChannel(1, {
      name: 'Mail strict',
      pluginId: 'mail',
      onlyBoundPluginTools: true,
    });
    const relaxed = await store.createChannel(1, {
      name: 'Mail relaxed',
      pluginId: 'mail',
    });

    expect(strict.onlyBoundPluginTools).toBe(true);
    expect(relaxed.onlyBoundPluginTools).toBe(false);

    const toggled = await store.updateChannel(1, relaxed.id, {
      onlyBoundPluginTools: true,
    });

    expect(toggled).toMatchObject({
      name: 'Mail relaxed',
      pluginId: 'mail',
      onlyBoundPluginTools: true,
    });

    const cleared = await store.updateChannel(1, strict.id, {
      onlyBoundPluginTools: null,
    });

    expect(cleared.onlyBoundPluginTools).toBe(false);
    expect(cleared.pluginId).toBe('mail');
  });

  it('keeps a partial edit isolated and renames the channel conversation', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, {
      name: 'Design',
      icon: 'pencil-outline',
      purpose: 'Interface work.',
    });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);
    await store.createChannel(1, { name: 'Research' });

    await expect(
      store.updateChannel(1, channel.id, { name: 'research' })
    ).rejects.toMatchObject({ code: 'name-taken' });

    const renamed = await store.updateChannel(1, channel.id, {
      name: 'Product design',
    });

    expect(renamed).toMatchObject({
      name: 'Product design',
      icon: 'pencil-outline',
      purpose: 'Interface work.',
    });
    expect(
      await db.getFirstAsync<{ title: string }>(
        'SELECT title FROM conversations WHERE id = ?',
        conversationId
      )
    ).toEqual({ title: 'Product design' });

    await expect(
      store.updateChannel(1, 'ch_missing', { purpose: 'Nope' })
    ).rejects.toMatchObject({ code: 'not-found' });
  });

  it('normalizes unknown stored identity values on read', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Design' });

    await db.runAsync(
      'UPDATE channels SET icon = ?, purpose = ? WHERE id = ?',
      'not-a-real-icon',
      '   ',
      channel.id
    );

    const [reloaded] = await store.listChannels(1);

    expect(reloaded.icon).toBeNull();
    expect(reloaded.purpose).toBeNull();
  });

  it('reorders the flat list and clamps the target index', async () => {
    const store = getChannelStore(db);
    const first = await store.createChannel(1, { name: 'First' });
    const second = await store.createChannel(1, { name: 'Second' });
    const third = await store.createChannel(1, { name: 'Third' });

    await store.moveChannel(1, third.id, 0);
    expect((await store.listChannels(1)).map((channel) => channel.id)).toEqual([
      third.id,
      first.id,
      second.id,
    ]);

    await store.moveChannel(1, third.id, 99);
    expect((await store.listChannels(1)).map((channel) => channel.id)).toEqual([
      first.id,
      second.id,
      third.id,
    ]);
  });

  it(`enforces the ${MAX_CHANNELS}-channel limit`, async () => {
    const store = getChannelStore(db);

    for (let index = 0; index < MAX_CHANNELS; index += 1) {
      await store.createChannel(1, { name: `Channel ${index}` });
    }

    await expect(store.createChannel(1, { name: 'One too many' })).rejects.toBeInstanceOf(
      ChannelError
    );
    await expect(store.createChannel(1, { name: 'One too many' })).rejects.toMatchObject({
      code: 'limit-reached',
    });
  });

  it('creates exactly one persistent conversation per channel', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Design', pluginId: 'calendar' });

    const first = await store.getOrCreateChannelConversation(1, channel.id);
    const second = await store.getOrCreateChannelConversation(1, channel.id);

    expect(second.conversationId).toBe(first.conversationId);
    expect(
      await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM conversations WHERE channel_id = ?',
        channel.id
      )
    ).toEqual({ count: 1 });
    expect(first.channel.pluginId).toBe('calendar');
  });

  it('finds the oldest active channel bound to a plugin', async () => {
    const store = getChannelStore(db);
    const first = await store.createChannel(1, { name: 'Plugin home', pluginId: 'calendar' });
    await store.createChannel(1, { name: 'Other', pluginId: 'mail' });
    await store.createChannel(1, { name: 'Plugin second', pluginId: 'calendar' });

    expect(await store.findChannelByPluginId(1, 'calendar')).toMatchObject({
      id: first.id,
      pluginId: 'calendar',
    });
    expect(await store.findChannelByPluginId(1, 'missing')).toBeNull();

    await store.archiveChannel(1, first.id);
    const active = await store.findChannelByPluginId(1, 'calendar');
    expect(active?.name).toBe('Plugin second');

    await store.archiveChannel(1, active!.id);
    expect(await store.findChannelByPluginId(1, 'calendar')).toBeNull();

    await seedUser(db, 2, 'Other');
    expect(await store.findChannelByPluginId(2, 'calendar')).toBeNull();
  });

  it('saves a plain conversation as its channel thread', async () => {
    const store = getChannelStore(db);
    const conversationId = await insertPlainConversation(db, 1);
    await insertAssistantMessage(db, 1, conversationId, Date.now());

    const channel = await store.saveConversationAsChannel(1, conversationId, {
      name: 'Launch notes',
      pluginId: 'ci',
      onlyBoundPluginTools: true,
    });

    expect(channel).toMatchObject({
      name: 'Launch notes',
      pluginId: 'ci',
      onlyBoundPluginTools: true,
    });

    const opened = await store.getOrCreateChannelConversation(1, channel.id);
    expect(opened.conversationId).toBe(conversationId);
    expect(
      await db.getFirstAsync<{ title: string; channel_id: string }>(
        'SELECT title, channel_id FROM conversations WHERE id = ?',
        conversationId
      )
    ).toEqual({ title: 'Launch notes', channel_id: channel.id });
    expect(
      await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM messages WHERE conversation_id = ?',
        conversationId
      )
    ).toEqual({ count: 1 });
  });

  it('never steals a conversation that already belongs to a channel', async () => {
    const store = getChannelStore(db);
    const conversationId = await insertPlainConversation(db, 1);
    await store.saveConversationAsChannel(1, conversationId, { name: 'First' });

    await expect(
      store.saveConversationAsChannel(1, conversationId, { name: 'Second' })
    ).rejects.toMatchObject({ code: 'already-channel' });
    expect(await store.listChannels(1)).toHaveLength(1);
  });

  it('rejects saving another user’s chat or a duplicate channel name', async () => {
    const store = getChannelStore(db);
    const mine = await insertPlainConversation(db, 1);
    await seedUser(db, 2, 'Other');
    const theirs = await insertPlainConversation(db, 2, 'Theirs');
    await store.createChannel(1, { name: 'Taken' });

    await expect(
      store.saveConversationAsChannel(1, theirs, { name: 'Fresh' })
    ).rejects.toMatchObject({ code: 'not-found' });
    await expect(
      store.saveConversationAsChannel(1, mine, { name: 'taken' })
    ).rejects.toMatchObject({ code: 'name-taken' });
    expect(await store.listChannels(1)).toHaveLength(1);
  });

  it('marks unread assistant, approval and permission items newer than last_read_at', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Design' });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);
    const now = Date.now();

    await insertAssistantMessage(db, 1, conversationId, now);
    expect((await store.listChannels(1))[0].unread).toBe(true);

    await store.markChannelRead(1, channel.id, now + 1);
    expect((await store.listChannels(1))[0].unread).toBe(false);

    await db.runAsync(
      `INSERT INTO agent_tasks (id, user_id, conversation_id, status, created_at, updated_at)
       VALUES ('task-1', 1, ?, 'awaiting_approval', ?, ?)`,
      conversationId,
      now + 2,
      now + 2
    );
    expect((await store.listChannels(1))[0].unread).toBe(true);

    await store.markChannelRead(1, channel.id, now + 3);
    await db.runAsync(
      `INSERT INTO permission_requests
         (id, user_id, agent_id, agent_name, agent_role, category, risk, tool_name,
          project_id, project_label, conversation_id, title, summary, actions, target,
          reason, scope_key, allow_always, status, created_at, expires_at, metadata)
       VALUES ('permission-1', 1, 'master', 'Orbit', 'master', 'files', 'medium', 'file_write',
               'orbit-workspace', 'Orbit', ?, 'Write file', 'Write a file', '[]', 'notes.txt',
               'Needs approval', 'scope', 0, 'pending', ?, ?, '{}')`,
      conversationId,
      now + 4,
      now + 5
    );
    expect((await store.listChannels(1))[0].unread).toBe(true);
  });

  it('never marks a welcome message as unread', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Design' });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);

    await insertAssistantMessage(
      db,
      1,
      conversationId,
      Date.now(),
      JSON.stringify({ kind: 'welcome', welcome: { suggestions: ['Start'] } })
    );

    expect((await store.listChannels(1))[0].unread).toBe(false);
  });

  it('suggests a unique name instead of failing the editor', async () => {
    const store = getChannelStore(db);
    await store.createChannel(1, { name: 'Design' });

    expect(await store.suggestChannelName(1, 'design')).toBe('design (2)');
  });
});
