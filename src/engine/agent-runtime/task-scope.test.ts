import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAgentTask, listAgentTasks } from '@/engine/agent-runtime/task-manager';
import { getChannelStore, type Channel, type ChannelSet, type Scope } from '@/engine/channels';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

vi.mock('expo-crypto', () => {
  let counter = 0;
  return { randomUUID: () => `uuid-${++counter}` };
});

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

describe('scoped agent task listing', () => {
  let db: TestDb;
  let set: ChannelSet;
  let design: Channel;
  let build: Channel;
  let loose: Channel;
  let designConversation: number;
  let buildConversation: number;
  let looseConversation: number;
  let channellessConversation: number;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db, USER_ID);
    await seedUser(db, OTHER_USER_ID);

    const store = getChannelStore(db);
    set = await store.createSet(USER_ID, { name: 'Alpha' });
    design = await store.createChannel(USER_ID, { name: 'Design' });
    build = await store.createChannel(USER_ID, { name: 'Build' });
    loose = await store.createChannel(USER_ID, { name: 'Loose' });
    await store.assignChannelToSet(USER_ID, build.id, set.id);

    designConversation = await seedConversation(db, USER_ID, design.id);
    buildConversation = await seedConversation(db, USER_ID, build.id);
    looseConversation = await seedConversation(db, USER_ID, loose.id);
    channellessConversation = await seedConversation(db, USER_ID, null);

    await createAgentTask(db, {
      userId: USER_ID,
      title: 'Design task',
      conversationId: designConversation,
    });
    await createAgentTask(db, {
      userId: USER_ID,
      title: 'Build task',
      conversationId: buildConversation,
    });
    await createAgentTask(db, {
      userId: USER_ID,
      title: 'Loose task',
      conversationId: looseConversation,
    });
    await createAgentTask(db, {
      userId: USER_ID,
      title: 'Channel-less task',
      conversationId: channellessConversation,
    });
    await createAgentTask(db, { userId: USER_ID, title: 'No conversation task' });
    await createAgentTask(db, {
      userId: OTHER_USER_ID,
      title: 'Other user task',
      conversationId: await seedConversation(db, OTHER_USER_ID, null),
    });
  });

  afterEach(() => {
    db.close();
  });

  async function titles(scope?: Scope): Promise<string[]> {
    const tasks = await listAgentTasks(db, USER_ID, 100, scope ? { scope } : {});

    return tasks.map((task) => task.title).sort();
  }

  it('Everything returns every task of the user, including channel-less ones', async () => {
    expect(await titles()).toEqual([
      'Build task',
      'Channel-less task',
      'Design task',
      'Loose task',
      'No conversation task',
    ]);
  });

  it('Set scope returns tasks whose conversation channel belongs to the set', async () => {
    expect(await titles({ kind: 'set', setId: set.id })).toEqual(['Build task']);
  });

  it('Channel scope returns tasks from that channel only', async () => {
    expect(await titles({ kind: 'channel', channelId: design.id })).toEqual([
      'Design task',
    ]);
    expect(await titles({ kind: 'channel', channelId: loose.id })).toEqual([
      'Loose task',
    ]);
  });
});
