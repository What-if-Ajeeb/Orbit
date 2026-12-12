import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getChannelStore } from '@/engine/channels';
import {
  computeBottomNavDots,
  computeChatDot,
  computeMakeDot,
  computeTasksDot,
  loadBottomNavSignals,
  type ChatDotChannel,
} from '@/features/navigation/state/bottom-navigation-signals';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

type TestDb = ReturnType<typeof openTestDatabase>;

const USER_ID = 1;

function chatChannel(overrides: Partial<ChatDotChannel> = {}): ChatDotChannel {
  return {
    id: 'ch_a',
    setId: null,
    muted: false,
    unread: true,
    archivedAt: null,
    ...overrides,
  };
}

describe('footer dot calculation', () => {
  it('only raises the chat dot for unread, unmuted, in-scope channels', () => {
    const channels = [
      chatChannel({ id: 'ch_a', setId: 'set_1' }),
      chatChannel({ id: 'ch_b', setId: 'set_2', unread: false }),
      chatChannel({ id: 'ch_c', setId: 'set_1', muted: true }),
      chatChannel({ id: 'ch_d', setId: 'set_1', archivedAt: 3 }),
    ];

    expect(computeChatDot({ channels, scope: { kind: 'everything' } })).toBe(true);
    expect(
      computeChatDot({ channels, scope: { kind: 'set', setId: 'set_1' } })
    ).toBe(true);
    expect(
      computeChatDot({ channels, scope: { kind: 'set', setId: 'set_3' } })
    ).toBe(false);
    expect(
      computeChatDot({ channels, scope: { kind: 'channel', channelId: 'ch_b' } })
    ).toBe(false);
    expect(
      computeChatDot({ channels, scope: { kind: 'channel', channelId: 'ch_c' } })
    ).toBe(false);
  });

  it('respects the check-ins mute only for check-in-only unread', () => {
    const checkIn = [chatChannel({ unreadIsCheckIn: true })];
    const mixed = [chatChannel({ unreadIsCheckIn: false })];

    expect(computeChatDot({ channels: checkIn, scope: { kind: 'everything' } })).toBe(
      true
    );
    expect(
      computeChatDot({
        channels: checkIn,
        scope: { kind: 'everything' },
        checkInsMuted: true,
      })
    ).toBe(false);
    expect(
      computeChatDot({
        channels: mixed,
        scope: { kind: 'everything' },
        checkInsMuted: true,
      })
    ).toBe(true);
  });

  it('raises the tasks dot only for visible needs-input tasks', () => {
    expect(
      computeTasksDot([{ id: 't1', kind: 'turn', status: 'awaiting_approval', attempts: 0 }])
    ).toBe(true);
    expect(
      computeTasksDot([{ id: 't2', kind: 'workflow', status: 'blocked', attempts: 0 }])
    ).toBe(true);
    expect(
      computeTasksDot([{ id: 't3', kind: 'turn', status: 'running', attempts: 0 }])
    ).toBe(false);
    expect(
      computeTasksDot([{ id: 't4', kind: 'turn', status: 'running', attempts: 2 }])
    ).toBe(false);
    expect(
      computeTasksDot([{ id: 't5', kind: 'turn', status: 'paused', attempts: 1 }])
    ).toBe(true);
    expect(
      computeTasksDot([{ id: 't6', kind: 'turn', status: 'completed', attempts: 1 }])
    ).toBe(false);
  });

  it('raises the make dot only while a workflow run is running', () => {
    expect(computeMakeDot([{ status: 'success' }, { status: 'running' }])).toBe(true);
    expect(computeMakeDot([{ status: 'success' }, { status: 'failed' }])).toBe(false);
  });

  it('combines the three dots', () => {
    expect(
      computeBottomNavDots({
        channels: [chatChannel()],
        tasks: [{ id: 't1', kind: 'workflow', status: 'blocked', attempts: 0 }],
        workflowRuns: [{ status: 'running' }],
        scope: { kind: 'everything' },
      })
    ).toEqual({ chat: true, tasks: true, make: true });
  });
});

describe('scoped footer signals (SQLite)', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (?, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      USER_ID,
      Date.now()
    );
  });

  afterEach(() => {
    db.close();
  });

  async function seedTask(
    id: string,
    conversationId: number | null,
    status: string,
    attempts = 0
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO agent_tasks (id, user_id, conversation_id, kind, status, attempts, created_at, updated_at)
       VALUES (?, ?, ?, 'turn', ?, ?, 1, 1)`,
      id,
      USER_ID,
      conversationId,
      status,
      attempts
    );
  }

  async function seedRun(
    workflowId: number,
    conversationId: number | null,
    status: string
  ): Promise<void> {
    await db.runAsync(
      `INSERT INTO workflow_runs (user_id, workflow_id, conversation_id, status, started_at, summary, traces)
       VALUES (?, ?, ?, ?, 1, '', '[]')`,
      USER_ID,
      workflowId,
      conversationId,
      status
    );
  }

  it('keeps dots scoped to the active set or channel', async () => {
    const store = getChannelStore(db);
    const design = await store.createChannel(USER_ID, { name: 'Design' });
    const build = await store.createChannel(USER_ID, { name: 'Build' });
    const designConversation = (await store.getOrCreateChannelConversation(USER_ID, design.id))
      .conversationId;
    const buildConversation = (await store.getOrCreateChannelConversation(USER_ID, build.id))
      .conversationId;
    const workflowId = Number(
      (
        await db.runAsync(
          `INSERT INTO workflows (user_id, name, instruction, created_at, updated_at)
           VALUES (?, 'Daily', 'Review.', 1, 1)`,
          USER_ID
        )
      ).lastInsertRowId
    );

    await seedTask('t_design', designConversation, 'awaiting_approval');
    await seedTask('t_build_blocked', buildConversation, 'blocked', 1);
    await seedTask('t_build_running', buildConversation, 'running');
    await seedRun(workflowId, designConversation, 'running');
    await seedRun(workflowId, buildConversation, 'success');

    const designSignals = await loadBottomNavSignals(db, USER_ID, {
      kind: 'channel',
      channelId: design.id,
    });
    expect(designSignals.tasks.map((task) => task.id)).toEqual(['t_design']);
    expect(designSignals.workflowRuns).toEqual([{ status: 'running' }]);

    const designDots = computeBottomNavDots({
      channels: [],
      scope: { kind: 'channel', channelId: design.id },
      ...designSignals,
    });
    expect(designDots).toMatchObject({ tasks: true, make: true });

    const buildSignals = await loadBottomNavSignals(db, USER_ID, {
      kind: 'channel',
      channelId: build.id,
    });
    const buildDots = computeBottomNavDots({
      channels: [],
      scope: { kind: 'channel', channelId: build.id },
      ...buildSignals,
    });
    expect(buildDots).toMatchObject({ tasks: true, make: false });
  });

  it('drops the chat dot once a channel is muted', async () => {
    const store = getChannelStore(db);
    const design = await store.createChannel(USER_ID, { name: 'Design' });
    const { conversationId } = await store.getOrCreateChannelConversation(
      USER_ID,
      design.id
    );

    await db.runAsync(
      `INSERT INTO messages (user_id, role, content, created_at, conversation_id)
       VALUES (?, 'assistant', 'Done.', 2, ?)`,
      USER_ID,
      conversationId
    );

    const scope = { kind: 'channel' as const, channelId: design.id };
    const before = await store.listChannels(USER_ID);
    expect(computeChatDot({ channels: before, scope })).toBe(true);

    await store.setChannelMuted(USER_ID, design.id, true);

    const after = await store.listChannels(USER_ID);
    expect(computeChatDot({ channels: after, scope })).toBe(false);
  });
});
