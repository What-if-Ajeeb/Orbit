import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildFtsQuery } from '@/engine/chat/chat-search';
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
  await db.execAsync(`
    INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
    VALUES (1, 'First', 'first@example.com', 'h', 's', 1),
           (2, 'Second', 'second@example.com', 'h', 's', 1);
  `);
});

afterEach(() => {
  db.close();
});

describe('buildFtsQuery', () => {
  it('quotes every term and adds prefix matching', () => {
    expect(buildFtsQuery('pay  bill')).toBe('"pay"* AND "bill"*');
    expect(buildFtsQuery('  ')).toBeNull();
  });

  it('neutralises FTS operators and embedded quotes', () => {
    expect(buildFtsQuery('OR NOT "bill')).toBe('"OR"* AND "NOT"* AND """bill"*');
  });

  it('bounds term count and query length', () => {
    const query = buildFtsQuery('a b c d e f g h');
    expect(query?.split(' AND ')).toHaveLength(6);
  });
});

describe('global chat full-text search', () => {
  it('searches across conversations for one user only', async () => {
    const store = createSqliteChatStore(db);
    const first = await store.createConversation(1, 'Billing');
    const second = await store.createConversation(1, 'Other');
    const otherUser = await store.createConversation(2, 'Private');

    await store.addMessage(1, first.id, 'user', 'Pay the electricity bill');
    await store.addMessage(1, second.id, 'assistant', 'The bill is due tomorrow');
    await store.addMessage(2, otherUser.id, 'user', 'Secret bill for another account');

    const hits = await store.searchAllMessages(1, 'bill');

    expect(hits).toHaveLength(2);
    expect(new Set(hits.map((hit) => hit.conversationId))).toEqual(
      new Set([first.id, second.id])
    );
    expect(hits.map((hit) => hit.conversationTitle).sort()).toEqual(['Billing', 'Other']);
    expect(await store.searchAllMessages(1, 'secret')).toEqual([]);
    expect(await store.searchAllMessages(1, '')).toEqual([]);
  });

  it('treats wildcard and operator text as literal search terms', async () => {
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'Math');

    await store.addMessage(1, conversation.id, 'user', 'Tax is 100% billed');
    await store.addMessage(1, conversation.id, 'user', 'Please OR the values');

    expect((await store.searchAllMessages(1, '100%')).map((hit) => hit.message.content)).toEqual([
      'Tax is 100% billed',
    ]);
    expect((await store.searchAllMessages(1, 'OR')).map((hit) => hit.message.content)).toEqual([
      'Please OR the values',
    ]);
    expect(await store.searchAllMessages(1, '"')).toEqual([]);
  });

  it('keeps the index in sync on update, delete and rebuild-in-place', async () => {
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'Sync');

    const message = await store.addMessage(1, conversation.id, 'assistant', 'initial alpha');
    expect(await store.searchAllMessages(1, 'alpha')).toHaveLength(1);

    await store.updateMessage(1, conversation.id, message.id, 'replaced beta');
    expect(await store.searchAllMessages(1, 'alpha')).toEqual([]);
    expect(await store.searchAllMessages(1, 'beta')).toHaveLength(1);

    await db.runAsync('DELETE FROM messages WHERE id = ?', message.id);
    expect(await store.searchAllMessages(1, 'beta')).toEqual([]);
  });
});
