import type { SQLiteDatabase } from 'expo-sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createSqliteChatStore } from '@/engine/chat/chat-store';

vi.mock('@/engine/buddy/rewards', () => ({
  rewardChatMessage: vi.fn(async () => undefined),
}));

type ConversationRow = {
  id: number;
  user_id: number;
  title: string;
  agent_id: string | null;
  created_at: number;
  updated_at: number;
};

type MessageRow = {
  id: number;
  user_id: number;
  conversation_id: number;
  role: string;
  content: string;
  meta: string | null;
  created_at: number;
  turn_key: string | null;
};

function likeToRegExp(pattern: string): RegExp {
  let source = '';
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index];
    if (character === '\\' && index + 1 < pattern.length) {
      const next = pattern[index + 1];
      source += next.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      index += 1;
      continue;
    }
    if (character === '%') {
      source += '.*';
      continue;
    }
    if (character === '_') {
      source += '.';
      continue;
    }
    source += character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`, 'i');
}

function makeDb() {
  const conversations: ConversationRow[] = [];
  const messages: MessageRow[] = [];
  let nextConversationId = 1;
  let nextMessageId = 1;

  const conversationRow = (row: ConversationRow) => ({
    ...row,
    message_count: messages.filter((message) => message.conversation_id === row.id).length,
  });

  const db = {
    execAsync: vi.fn(async (_sql: string) => []),
    getFirstAsync: vi.fn(async (sql: string, ...params: unknown[]) => {
      if (sql.includes('turn_key = ?')) {
        const [userId, conversationId, role, turnKey] = params;
        const row = messages.find(
          (item) =>
            item.user_id === userId &&
            item.conversation_id === conversationId &&
            item.role === role &&
            item.turn_key === turnKey
        );

        return row
          ? {
              id: row.id,
              role: row.role,
              content: row.content,
              meta: row.meta,
              created_at: row.created_at,
            }
          : null;
      }

      if (sql.includes("role = 'assistant'")) {
        const id = params[0] as number;
        const userId = params[1] as number;
        const conversationId = params[2] as number;
        const row = messages.find(
          (item) =>
            item.id === id &&
            item.user_id === userId &&
            item.conversation_id === conversationId &&
            item.role === 'assistant'
        );

        return row
          ? {
              id: row.id,
              role: row.role,
              content: row.content,
              meta: row.meta,
              created_at: row.created_at,
            }
          : null;
      }

      if (sql.includes('WHERE id = ? AND user_id = ? AND conversation_id = ?')) {
        const id = params[0] as number;
        const userId = params[1] as number;
        const conversationId = params[2] as number;
        const row = messages.find(
          (item) =>
            item.id === id &&
            item.user_id === userId &&
            item.conversation_id === conversationId
        );

        return row
          ? {
              id: row.id,
              role: row.role,
              content: row.content,
              meta: row.meta,
              created_at: row.created_at,
            }
          : null;
      }

      if (sql.includes('FROM messages') && sql.includes('WHERE id = ?')) {
        const id = params[0] as number;
        const row = messages.find((item) => item.id === id);

        return row
          ? {
              id: row.id,
              role: row.role,
              content: row.content,
              meta: row.meta,
              created_at: row.created_at,
            }
          : null;
      }

      if (sql.includes('COUNT(*) AS messages')) {
        const userId = params[0] as number;
        const conversationId = params[1] as number;
        const rows = messages.filter(
          (message) => message.user_id === userId && message.conversation_id === conversationId
        );
        return {
          messages: rows.length,
          bytes: rows.reduce(
            (total, message) => total + message.content.length + (message.meta?.length ?? 0),
            0
          ),
        };
      }

      const id = params[0] as number;
      const userId = params[1] as number;
      const row = conversations.find(
        (item) => item.id === id && item.user_id === userId
      );

      return row ? conversationRow(row) : null;
    }),
    getAllAsync: vi.fn(async (sql: string, ...params: unknown[]) => {
      if (sql.includes('FROM conversations')) {
        const userId = params[0] as number;
        const agentId =
          typeof params[1] === 'string' ? (params[1] as string) : null;
        const limit = Number(params[params.length - 1] ?? 100);

        return conversations
          .filter(
            (item) =>
              item.user_id === userId && (agentId === null || item.agent_id === agentId)
          )
          .sort((a, b) => b.updated_at - a.updated_at || b.id - a.id)
          .slice(0, limit)
          .map(conversationRow);
      }

      if (sql.includes('content LIKE')) {
        const userId = params[0] as number;
        const conversationId = params[1] as number;
        const limit = Number(params[params.length - 1] ?? 20);
        const patterns = (params.slice(2, -1) as string[]).map(likeToRegExp);

        return messages
          .filter(
            (message) =>
              message.user_id === userId &&
              message.conversation_id === conversationId &&
              patterns.every((pattern) => pattern.test(message.content))
          )
          .sort((a, b) => b.id - a.id)
          .slice(0, limit)
          .map((message) => ({
            id: message.id,
            role: message.role,
            content: message.content,
            meta: message.meta,
            created_at: message.created_at,
          }));
      }

      const userId = params[0] as number;
      const conversationId = params[1] as number;
      const paged = sql.includes('id < ?');
      const beforeId = paged ? (params[2] as number | null) : null;
      const limit = Number(paged ? params[4] : params[2] ?? 100);

      return messages
        .filter(
          (message) =>
            message.user_id === userId &&
            message.conversation_id === conversationId &&
            (beforeId === null || message.id < beforeId)
        )
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .sort((a, b) => a.id - b.id)
        .map((message) => ({
          id: message.id,
          role: message.role,
          content: message.content,
          meta: message.meta,
          created_at: message.created_at,
        }));
    }),
    runAsync: vi.fn(async (sql: string, ...params: unknown[]) => {
      if (sql.startsWith('INSERT INTO conversations')) {
        const id = nextConversationId++;
        conversations.push({
          id,
          user_id: params[0] as number,
          title: params[1] as string,
          agent_id: (params[2] as string | null) ?? null,
          created_at: params[3] as number,
          updated_at: params[4] as number,
        });
        return { lastInsertRowId: id, changes: 1 };
      }

      if (sql.startsWith('INSERT INTO messages') || sql.startsWith('INSERT OR IGNORE INTO messages')) {
        const turnKey = (params[6] as string | null) ?? null;
        const existing = turnKey
          ? messages.find(
              (message) =>
                message.user_id === (params[0] as number) &&
                message.conversation_id === (params[1] as number) &&
                message.role === (params[2] as string) &&
                message.turn_key === turnKey
            )
          : undefined;

        if (existing) {
          return { lastInsertRowId: existing.id, changes: 0 };
        }

        const id = nextMessageId++;
        messages.push({
          id,
          user_id: params[0] as number,
          conversation_id: params[1] as number,
          role: params[2] as string,
          content: params[3] as string,
          meta: (params[4] as string | null) ?? null,
          created_at: params[5] as number,
          turn_key: turnKey,
        });
        return { lastInsertRowId: id, changes: 1 };
      }

      if (sql.startsWith('UPDATE messages')) {
        if (sql.includes('SET meta = ?') && !sql.includes('content = ?')) {
          const meta = (params[0] as string | null) ?? null;
          const id = params[1] as number;
          const userId = params[2] as number;
          const conversationId = params[3] as number;
          const row = messages.find(
            (item) =>
              item.id === id &&
              item.user_id === userId &&
              item.conversation_id === conversationId
          );

          if (row) {
            row.meta = meta;
          }

          return { changes: row ? 1 : 0 };
        }

        const content = params[0] as string;
        const meta = (params[1] as string | null) ?? null;
        const turnKey = (params[2] as string | null) ?? null;
        const id = params[3] as number;
        const userId = params[4] as number;
        const conversationId = params[5] as number;
        const row = messages.find(
          (item) =>
            item.id === id &&
            item.user_id === userId &&
            item.conversation_id === conversationId
        );

        if (row) {
          row.content = content;
          row.meta = meta;
          row.turn_key = turnKey;
        }

        return { changes: row ? 1 : 0 };
      }

      if (sql.startsWith('UPDATE conversations')) {
        if (sql.includes('updated_at') && !sql.includes('CASE')) {
          const now = params[0] as number;
          const id = params[1] as number;
          const userId = params[2] as number;
          const row = conversations.find(
            (item) => item.id === id && item.user_id === userId
          );

          if (row) {
            row.updated_at = now;
          }

          return { changes: row ? 1 : 0 };
        }

        if (sql.includes('CASE')) {
          const title = params[0] as string;
          const now = params[2] as number;
          const id = params[3] as number;
          const userId = params[4] as number;
          const row = conversations.find(
            (item) => item.id === id && item.user_id === userId
          );

          if (row) {
            if (row.title === 'New chat' && title) {
              row.title = title;
            }
            row.updated_at = now;
          }

          return { changes: 1 };
        }

        const title = params[0] as string;
        const id = params[1] as number;
        const userId = params[2] as number;
        const row = conversations.find(
          (item) => item.id === id && item.user_id === userId
        );

        if (row) {
          row.title = title;
        }

        return { changes: row ? 1 : 0 };
      }

      if (sql.startsWith('DELETE FROM messages')) {
        const userId = params[0] as number;
        const conversationId = params[1] as number;

        for (let index = messages.length - 1; index >= 0; index -= 1) {
          const message = messages[index];
          if (message.user_id === userId && message.conversation_id === conversationId) {
            messages.splice(index, 1);
          }
        }

        return { changes: 1 };
      }

      if (sql.startsWith('DELETE FROM conversations')) {
        const id = params[0] as number;
        const userId = params[1] as number;
        const index = conversations.findIndex(
          (item) => item.id === id && item.user_id === userId
        );

        if (index >= 0) {
          conversations.splice(index, 1);
        }

        return { changes: 1 };
      }

      return { changes: 0 };
    }),
  };

  return db as unknown as SQLiteDatabase;
}

describe('SQLite chat store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('scopes conversations by agent and user', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);

    await store.createConversation(1, 'New chat', 'master');
    await store.createConversation(1, 'Research', 'research');
    await store.createConversation(2, 'Other user', 'master');

    expect((await store.listConversations(1)).map((item) => item.title)).toEqual([
      'Research',
      'New chat',
    ]);
    expect((await store.listConversations(1, 50, 'research')).map((item) => item.title)).toEqual([
      'Research',
    ]);
    expect(await store.getConversation(2, 1)).toBeNull();
  });

  it('renames only the requested conversation and keeps its recency', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    const renamed = await store.renameConversation(1, conversation.id, '  Project   notes  ');

    expect(renamed.title).toBe('Project notes');
    expect(renamed.updatedAt).toBe(conversation.updatedAt);
    expect((await store.getConversation(1, conversation.id))?.title).toBe('Project notes');
  });

  it('persists attachment metadata and tool events on messages', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    await store.addMessage(
      1,
      conversation.id,
      'user',
      'Check this file',
      [],
      [],
      {
        agentId: 'research',
        attachments: [
          {
            id: 'att_1',
            name: 'note.txt',
            kind: 'document',
            mimeType: 'text/plain',
            uri: 'file:///note.txt',
            size: 12,
            textPreview: 'hello',
          },
        ],
      }
    );

    await store.addMessage(1, conversation.id, 'assistant', 'Done', [], [], {
      toolEvents: [
        {
          id: 'tool_1',
          toolName: 'google_gmail_search',
          status: 'success',
          startedAt: 10,
          endedAt: 20,
          durationMs: 10,
          summary: 'Searched Gmail',
        },
      ],
    });

    const messages = await store.listMessages(1, conversation.id);

    expect(messages[0].attachments?.[0]).toMatchObject({
      id: 'att_1',
      name: 'note.txt',
      textPreview: 'hello',
    });
    expect(messages[0].agentId).toBe('research');
    expect(messages[1].toolEvents?.[0]).toMatchObject({
      toolName: 'google_gmail_search',
      status: 'success',
    });
  });

  it('round-trips skill metadata on tool events', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    await store.addMessage(1, conversation.id, 'assistant', 'Done', [], [], {
      toolEvents: [
        {
          id: 'skill_1',
          toolName: 'skill_web_research_research_topic',
          status: 'success',
          startedAt: 10,
          endedAt: 30,
          durationMs: 20,
          summary: '“Web Research” finished',
          skill: {
            id: 'skill_web_research',
            name: 'Web Research',
            description: 'Research a topic using web sources.',
            capability: 'research_topic',
          },
        },
      ],
    });

    const messages = await store.listMessages(1, conversation.id);

    expect(messages[0].toolEvents?.[0].skill).toEqual({
      id: 'skill_web_research',
      name: 'Web Research',
      description: 'Research a topic using web sources.',
      capability: 'research_topic',
    });
    expect(messages[0].toolEvents?.[0].summary).toBe('“Web Research” finished');
  });

  it('round-trips the interrupted flag in message meta', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    await store.addMessage(1, conversation.id, 'user', 'Explain this');
    await store.addMessage(1, conversation.id, 'assistant', 'Partial answer', [], [], {
      interrupted: true,
      agentStatus: 'cancelled',
    });

    const messages = await store.listMessages(1, conversation.id);

    expect(messages[1].interrupted).toBe(true);
    expect(messages[1].agentStatus).toBe('cancelled');
  });

  it('round-trips the ask-by-name Buddy marker in message meta', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    await store.addMessage(1, conversation.id, 'user', 'Kiko, what do you think?', [], [], {
      buddy: { source: 'user', asked: true },
    });
    await store.addMessage(1, conversation.id, 'assistant', 'I think it is fine.', [], [], {
      buddy: { source: 'ai', offline: false },
    });

    const messages = await store.listMessages(1, conversation.id);
    expect(messages[0].buddy).toEqual({ source: 'user', asked: true });
    expect(messages[1].buddy).toEqual({ source: 'ai', offline: false });
  });

  it('round-trips a plugin post marker and strips unsafe links', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'master');

    await store.addMessage(1, conversation.id, 'assistant', 'Release 42 is ready.', [], [], {
      kind: 'plugin_post',
      pluginId: 'ci.plugin',
      pluginPost: { title: 'Build finished', url: '/plugin/ci.plugin?screen=builds' },
    });
    await store.addMessage(1, conversation.id, 'assistant', 'No link.', [], [], {
      kind: 'plugin_post',
      pluginId: 'ci.plugin',
      pluginPost: { title: 'Second', url: 'https://evil.example/plugin/ci.plugin' },
    });

    const messages = await store.listMessages(1, conversation.id);

    expect(messages[0]).toMatchObject({
      kind: 'plugin_post',
      pluginId: 'ci.plugin',
      pluginPost: {
        title: 'Build finished',
        url: '/plugin/ci.plugin?screen=builds',
      },
    });
    expect(messages[1].pluginPost).toEqual({ title: 'Second', url: null });
  });

  it('round-trips status overview chips and strips unsafe links', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'master');

    await store.addMessage(1, conversation.id, 'assistant', '#Design — 2 open tasks', [], [], {
      statusOverview: {
        channels: [
          { channelId: 'ch_1', name: 'Design', deepLink: '/channels/ch_1' },
          { channelId: 'ch_2', name: 'Evil', deepLink: 'https://evil.example/ch_2' },
        ],
      },
    });

    const messages = await store.listMessages(1, conversation.id);

    expect(messages[0].statusOverview).toEqual({
      channels: [{ channelId: 'ch_1', name: 'Design', deepLink: '/channels/ch_1' }],
    });
  });

  it('updates the title on the first user message and deletes scoped data', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1);

    await store.addMessage(1, conversation.id, 'user', 'Plan the release');

    const updated = await store.getConversation(1, conversation.id);
    expect(updated?.title).toBe('Plan the release');
    expect(updated?.messageCount).toBe(1);

    await store.deleteConversation(1, conversation.id);
    expect(await store.getConversation(1, conversation.id)).toBeNull();
    expect(await store.listMessages(1, conversation.id)).toEqual([]);
  });

  it('searches messages with bounded, escaped keywords inside one conversation', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'Search');
    const other = await store.createConversation(1, 'Other');

    await store.addMessage(1, conversation.id, 'user', 'Pay the electricity bill');
    await store.addMessage(1, conversation.id, 'assistant', 'Reminder set for 100% of the bill');
    await store.addMessage(1, other.id, 'user', 'Pay the electricity bill elsewhere');

    const hits = await store.searchMessages(1, conversation.id, 'pay  bill', 10);
    expect(hits.map((hit) => hit.content)).toEqual(['Pay the electricity bill']);

    const billHits = await store.searchMessages(1, conversation.id, 'bill', 10);
    expect(billHits.map((hit) => hit.content)).toEqual([
      'Reminder set for 100% of the bill',
      'Pay the electricity bill',
    ]);

    const escaped = await store.searchMessages(1, conversation.id, '100%');
    expect(escaped.map((hit) => hit.content)).toEqual(['Reminder set for 100% of the bill']);
    expect(await store.searchMessages(1, conversation.id, '')).toEqual([]);
  });

  it('replaces an assistant message in place without creating a duplicate', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    await store.addMessage(1, conversation.id, 'user', 'Question');
    const original = await store.addMessage(1, conversation.id, 'assistant', 'First answer');
    const replaced = await store.updateMessage(
      1,
      conversation.id,
      original.id,
      'Revised answer',
      [],
      [],
      { agentId: 'research' }
    );

    expect(replaced?.id).toBe(original.id);
    expect(replaced?.content).toBe('Revised answer');

    const messages = await store.listMessages(1, conversation.id);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ id: original.id, content: 'Revised answer' });
  });

  it('returns the existing row when a turn is saved twice', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    const first = await store.addMessage(1, conversation.id, 'assistant', 'Only once', [], [], {
      turnKey: 'turn-1',
    });
    const retried = await store.addMessage(1, conversation.id, 'assistant', 'Only once', [], [], {
      turnKey: 'turn-1',
    });

    expect(retried.id).toBe(first.id);
    expect(await store.listMessages(1, conversation.id)).toHaveLength(1);
  });

  it('allows one user and one assistant row for the same turn key', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');

    await store.addMessage(1, conversation.id, 'user', 'Hello', [], [], { turnKey: 'turn-2' });
    await store.addMessage(1, conversation.id, 'assistant', 'Hi', [], [], { turnKey: 'turn-2' });

    expect(await store.listMessages(1, conversation.id)).toHaveLength(2);
  });

  it('persists and clears feedback without touching the reply', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'New chat', 'research');
    const reply = await store.addMessage(1, conversation.id, 'assistant', 'Answer');

    const liked = await store.setMessageFeedback(1, conversation.id, reply.id, 'like');
    expect(liked?.feedback).toBe('like');
    expect(liked?.content).toBe('Answer');

    const disliked = await store.setMessageFeedback(1, conversation.id, reply.id, 'dislike');
    expect(disliked?.feedback).toBe('dislike');

    const cleared = await store.setMessageFeedback(1, conversation.id, reply.id, null);
    expect(cleared?.feedback).toBeUndefined();
    expect((await store.listMessages(1, conversation.id))[0].feedback).toBeUndefined();
  });

  it('does not attach feedback to user messages or another conversation', async () => {
    const db = makeDb();
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'One');
    const other = await store.createConversation(1, 'Two');
    const userMessage = await store.addMessage(1, conversation.id, 'user', 'Question');

    expect(await store.setMessageFeedback(1, conversation.id, userMessage.id, 'like')).toBeNull();
    expect(await store.setMessageFeedback(1, other.id, userMessage.id, 'like')).toBeNull();
  });
});
