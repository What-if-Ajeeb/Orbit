import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkflowStore } from '@/engine/agent-runtime/workflows';
import { getChannelStore, type Channel, type ChannelSet, type Scope } from '@/engine/channels';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-crypto', () => ({
  randomUUID: () => `uuid-${Math.random().toString(36).slice(2)}`,
}));
vi.mock('@/engine/ai/agent', () => ({ runAgent: vi.fn() }));
vi.mock('@/engine/ai/settings', () => ({ loadAiSettings: vi.fn(async () => ({})) }));
vi.mock('@/engine/chat/chat', () => ({ getChatStore: vi.fn(() => ({})) }));
vi.mock('@/engine/permissions/index', () => ({
  MASTER_AGENT: { id: 'master', name: 'Master' },
}));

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

describe('scoped workflow run listing', () => {
  let db: TestDb;
  let store: WorkflowStore;
  let set: ChannelSet;
  let design: Channel;
  let build: Channel;
  let designRun: number;
  let buildRun: number;
  let channellessRun: number;
  let detachedRun: number;
  let otherUserRun: number;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db, USER_ID);
    await seedUser(db, OTHER_USER_ID);
    store = new WorkflowStore(db);

    const channels = getChannelStore(db);
    set = await channels.createSet(USER_ID, { name: 'Alpha' });
    design = await channels.createChannel(USER_ID, { name: 'Design' });
    build = await channels.createChannel(USER_ID, { name: 'Build' });
    await channels.assignChannelToSet(USER_ID, build.id, set.id);

    const workflowId = await store.create(USER_ID, 'Daily review', 'Review the workspace.');
    designRun = await store.startRun(
      USER_ID,
      workflowId,
      await seedConversation(db, USER_ID, design.id)
    );
    buildRun = await store.startRun(
      USER_ID,
      workflowId,
      await seedConversation(db, USER_ID, build.id)
    );
    channellessRun = await store.startRun(
      USER_ID,
      workflowId,
      await seedConversation(db, USER_ID, null)
    );
    const detached = await db.runAsync(
      `INSERT INTO workflow_runs
        (user_id, workflow_id, conversation_id, status, started_at, summary, traces)
       VALUES (?, ?, NULL, 'success', 1, '', '[]')`,
      USER_ID,
      workflowId
    );
    detachedRun = Number(detached.lastInsertRowId);
    const otherWorkflowId = await store.create(OTHER_USER_ID, 'Other', 'Other.');
    otherUserRun = await store.startRun(
      OTHER_USER_ID,
      otherWorkflowId,
      await seedConversation(db, OTHER_USER_ID, null)
    );
  });

  afterEach(() => {
    db.close();
  });

  async function runIds(scope?: Scope): Promise<number[]> {
    const runs = await store.listRuns(USER_ID, 30, scope ? { scope } : {});

    return runs.map((run) => run.id).sort((left, right) => left - right);
  }

  it('Everything keeps today’s behavior, including runs without a conversation', async () => {
    expect(await runIds()).toEqual(
      [designRun, buildRun, channellessRun, detachedRun].sort((left, right) => left - right)
    );
    expect(await runIds()).not.toContain(otherUserRun);
  });

  it('Set scope joins runs through their conversation channel', async () => {
    expect(await runIds({ kind: 'set', setId: set.id })).toEqual([buildRun]);
  });

  it('Channel scope keeps runs from that channel only', async () => {
    expect(await runIds({ kind: 'channel', channelId: design.id })).toEqual([designRun]);
    expect(await runIds({ kind: 'channel', channelId: build.id })).toEqual([buildRun]);
  });
});
