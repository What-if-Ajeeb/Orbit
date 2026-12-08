import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { getChannelStore } from '@/engine/channels/store';
import { openTestDatabase } from '@/testing/node-sqlite';

import { deliverMonitorMessage, ensureMonitorConversation, MONITOR_CHANNEL_NAME } from '@/engine/monitoring/delivery';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('@/engine/buddy/rewards', () => ({
  rewardChatMessage: vi.fn(async () => undefined),
}));
vi.mock('@/engine/chat/chat', async () => {
  const { createSqliteChatStore } = await import('@/engine/chat/chat-store');
  return { getChatStore: (db: Parameters<typeof createSqliteChatStore>[0]) => createSqliteChatStore(db) };
});

type TestDb = ReturnType<typeof openTestDatabase>;

describe('monitoring channel delivery', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      Date.now()
    );
  });

  afterEach(() => {
    db.close();
  });

  it('reuses one local channel and labels brief rows', async () => {
    const first = await ensureMonitorConversation(db, 1);
    const second = await ensureMonitorConversation(db, 1);
    expect(second).toEqual(first);

    const channels = await getChannelStore(db).listChannels(1);
    expect(channels.map((channel) => channel.name)).toEqual([MONITOR_CHANNEL_NAME]);

    const message = await deliverMonitorMessage({
      db,
      userId: 1,
      content: 'Orbit morning brief\n- Task: Pay rent',
      kind: 'brief',
      now: Date.now(),
      aiGenerated: true,
    });
    expect(message.kind).toBe('brief');
    expect(message.aiGenerated).toBe(true);
    expect(message.expectsReply).toBe(false);
  });

  it('does not create a second channel when the user already made one', async () => {
    await getChannelStore(db).createChannel(1, { name: MONITOR_CHANNEL_NAME });
    const opened = await ensureMonitorConversation(db, 1);

    expect(opened.channelId).toBeTruthy();
    expect((await getChannelStore(db).listChannels(1)).map((channel) => channel.name)).toEqual([
      MONITOR_CHANNEL_NAME,
    ]);
  });
});
