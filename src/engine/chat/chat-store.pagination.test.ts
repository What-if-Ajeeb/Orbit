import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createSqliteChatStore } from '@/engine/chat/chat-store';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

vi.mock('@/engine/buddy/rewards', () => ({
  rewardChatMessage: vi.fn(async () => undefined),
}));

let db: TestDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (1, 'Test', 'test@example.com', 'hash', 'salt', ?)`,
    Date.now()
  );
});

describe('chat history pagination', () => {
  it('pages older messages without duplicates or gaps', async () => {
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'Long chat', 'master');

    for (let index = 1; index <= 250; index += 1) {
      await store.addMessage(1, conversation.id, index % 2 ? 'user' : 'assistant', `m${index}`);
    }

    const started = Date.now();
    const first = await store.listMessages(1, conversation.id, 100);
    const second = await store.listMessages(1, conversation.id, 100, {
      beforeId: first[0].id,
    });
    const third = await store.listMessages(1, conversation.id, 100, {
      beforeId: second[0].id,
    });
    const fourth = await store.listMessages(1, conversation.id, 100, {
      beforeId: third[0].id,
    });

    expect(Date.now() - started).toBeLessThan(2_000);
    const all = [...third, ...second, ...first];
    expect(first).toHaveLength(100);
    expect(second).toHaveLength(100);
    expect(third).toHaveLength(50);
    expect(fourth).toHaveLength(0);
    expect(new Set(all.map((message) => message.id)).size).toBe(250);
    expect(all.map((message) => message.id)).toEqual(
      Array.from({ length: 250 }, (_, index) => index + 1)
    );
    expect(all.at(-1)?.content).toBe('m250');

    const reopened = createSqliteChatStore(db);
    expect(await reopened.listMessages(1, conversation.id, 10)).toHaveLength(10);
  });

  it('never leaks messages across conversations and reports usage', async () => {
    const store = createSqliteChatStore(db);
    const first = await store.createConversation(1, 'First', 'master');
    const second = await store.createConversation(1, 'Second', 'master');

    await store.addMessage(1, first.id, 'user', 'only first');
    await store.addMessage(1, second.id, 'user', 'only second');

    expect((await store.listMessages(1, first.id, 10)).map((m) => m.content)).toEqual([
      'only first',
    ]);
    expect((await store.listMessages(1, second.id, 10)).map((m) => m.content)).toEqual([
      'only second',
    ]);
    expect(await store.conversationUsage(1, first.id)).toMatchObject({ messages: 1 });
    expect((await store.conversationUsage(1, first.id)).bytes).toBeGreaterThan(0);
  });
});
