import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactStore } from '@/engine/artifacts/store';
import { getChannelStore, type Channel, type ChannelSet, type Scope } from '@/engine/channels';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

type TestDb = ReturnType<typeof openTestDatabase>;

const USER_ID = 1;
const OTHER_USER_ID = 2;

async function seedUser(db: TestDb, id: number): Promise<void> {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, 'hash', 'salt', ?)`,
    id,
    `User ${id}`,
    `user${id}@example.com`,
    Date.now()
  );
}

async function seedConversation(
  db: TestDb,
  userId: number,
  channelId: string | null
): Promise<number> {
  const result = await db.runAsync(
    `INSERT INTO conversations (user_id, title, channel_id, created_at, updated_at)
     VALUES (?, 'Chat', ?, 1, 1)`,
    userId,
    channelId
  );

  return Number(result.lastInsertRowId);
}

describe('scoped artifact listing', () => {
  let db: TestDb;
  let store: ArtifactStore;
  let set: ChannelSet;
  let design: Channel;
  let build: Channel;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db, USER_ID);
    await seedUser(db, OTHER_USER_ID);
    store = new ArtifactStore(db);

    const channels = getChannelStore(db);
    set = await channels.createSet(USER_ID, { name: 'Alpha' });
    design = await channels.createChannel(USER_ID, { name: 'Design' });
    build = await channels.createChannel(USER_ID, { name: 'Build' });
    await channels.assignChannelToSet(USER_ID, build.id, set.id);

    const designConversation = await seedConversation(db, USER_ID, design.id);
    const buildConversation = await seedConversation(db, USER_ID, build.id);
    const channellessConversation = await seedConversation(db, USER_ID, null);

    await store.create(USER_ID, {
      title: 'Design artifact',
      type: 'markdown',
      content: 'design',
      conversationId: designConversation,
    });
    await store.create(USER_ID, {
      title: 'Build artifact',
      type: 'markdown',
      content: 'build',
      conversationId: buildConversation,
    });
    await store.create(USER_ID, {
      title: 'Channel-less artifact',
      type: 'markdown',
      content: 'no channel',
      conversationId: channellessConversation,
    });
    await store.create(USER_ID, {
      title: 'Detached artifact',
      type: 'markdown',
      content: 'no conversation',
    });
    await store.create(OTHER_USER_ID, {
      title: 'Other user artifact',
      type: 'markdown',
      content: 'other',
      conversationId: await seedConversation(db, OTHER_USER_ID, null),
    });
  });

  afterEach(() => {
    db.close();
  });

  async function titles(scope?: Scope): Promise<string[]> {
    const artifacts = await store.list(USER_ID, 200, scope ? { scope } : {});

    return artifacts.map((artifact) => artifact.title).sort();
  }

  it('Everything keeps today’s behavior, including detached artifacts', async () => {
    expect(await titles()).toEqual([
      'Build artifact',
      'Channel-less artifact',
      'Design artifact',
      'Detached artifact',
    ]);
  });

  it('Set scope joins artifacts through their conversation channel', async () => {
    expect(await titles({ kind: 'set', setId: set.id })).toEqual(['Build artifact']);
  });

  it('Channel scope keeps artifacts from that channel only', async () => {
    expect(await titles({ kind: 'channel', channelId: design.id })).toEqual([
      'Design artifact',
    ]);
    expect(await titles({ kind: 'channel', channelId: build.id })).toEqual([
      'Build artifact',
    ]);
  });
});
