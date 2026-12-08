import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MASTER_AGENT } from '@/engine/permissions/agents';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { getChannelStore } from '@/engine/channels/store';
import { channelPeekTool } from '@/engine/channels/peek-tools';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));

type TestDb = ReturnType<typeof openTestDatabase>;

const BASE = 1_800_000_000_000;

function agent(id: string) {
  return { ...MASTER_AGENT, id };
}

async function insertMessage(
  db: TestDb,
  conversationId: number,
  role: string,
  content: string,
  createdAt: number
) {
  await db.runAsync(
    `INSERT INTO messages (user_id, conversation_id, role, content, meta, created_at)
     VALUES (1, ?, ?, ?, NULL, ?)`,
    conversationId,
    role,
    content,
    createdAt
  );
}

describe('channel_peek', () => {
  let db: TestDb;
  let masterConversationId: number;
  let researchConversationId: number;
  let researchChannelId: string;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      BASE
    );

    const store = getChannelStore(db);
    const masterChannel = await store.createChannel(1, { name: 'Inbox' });
    const researchChannel = await store.createChannel(1, {
      name: 'Papers',
      ownerAgentId: 'research',
    });
    researchChannelId = researchChannel.id;
    masterConversationId = (
      await store.getOrCreateChannelConversation(1, masterChannel.id)
    ).conversationId;
    researchConversationId = (
      await store.getOrCreateChannelConversation(1, researchChannel.id)
    ).conversationId;

    await insertMessage(db, researchConversationId, 'user', 'find papers', BASE + 1000);
    await insertMessage(
      db,
      researchConversationId,
      'assistant',
      'key is sk-abcdefghijklmnop note',
      BASE + 2000
    );
    await insertMessage(db, masterConversationId, 'user', 'inbox question', BASE + 3000);
  });

  afterEach(() => {
    db.close();
  });

  it('lets the owner agent peek at its own channel with redaction', async () => {
    const result = await channelPeekTool.execute(
      { db, userId: 1, agent: agent('research'), conversationId: researchConversationId },
      {}
    );
    const parsed = JSON.parse(result.content) as {
      ok: boolean;
      messages: { role: string; content: string }[];
    };

    expect(parsed.ok).toBe(true);
    expect(parsed.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(parsed.messages[1].content).not.toContain('sk-abcdefghijklmnop');
    expect(parsed.messages[1].content).toContain('[key redacted]');
  });

  it('lets Master peek at an unowned channel', async () => {
    const result = await channelPeekTool.execute(
      { db, userId: 1, agent: MASTER_AGENT, conversationId: masterConversationId },
      {}
    );
    const parsed = JSON.parse(result.content) as { ok: boolean };

    expect(parsed.ok).toBe(true);
  });

  it('denies non-owners even with an explicit channel id', async () => {
    const masterPeek = await channelPeekTool.execute(
      { db, userId: 1, agent: MASTER_AGENT },
      { channelId: researchChannelId }
    );
    expect(JSON.parse(masterPeek.content)).toMatchObject({ ok: false });

    const researchPeek = await channelPeekTool.execute(
      { db, userId: 1, agent: agent('research') },
      { channelId: 'missing-channel' }
    );
    expect(JSON.parse(researchPeek.content)).toMatchObject({ ok: false });
  });

  it('caps the limit at twenty messages', async () => {
    for (let index = 0; index < 25; index += 1) {
      await insertMessage(
        db,
        masterConversationId,
        'user',
        `extra ${index}`,
        BASE + 10_000 + index
      );
    }

    const result = await channelPeekTool.execute(
      { db, userId: 1, agent: MASTER_AGENT, conversationId: masterConversationId },
      { limit: 99 }
    );
    const parsed = JSON.parse(result.content) as { messages: unknown[] };

    expect(parsed.messages).toHaveLength(20);
  });
});
