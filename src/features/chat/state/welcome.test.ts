import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { getChannelStore } from '@/engine/channels/index';
import { createSqliteChatStore } from '@/engine/chat/chat-store';
import {
  WELCOME_POLICY,
  WELCOME_PURPOSE_MAX_LENGTH,
  buildWelcomeContent,
  ensureWelcomeMessage,
  welcomeTemplateFor,
} from './welcome';

vi.mock('@/engine/buddy/rewards', () => ({
  rewardChatMessage: vi.fn(async () => undefined),
}));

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

function countQuestions(value: string): number {
  return value.split('?').length - 1;
}

describe('welcome policy', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('uses plugin-specific local templates with exactly three starters', () => {
    const tasks = welcomeTemplateFor('orbit.builtin.tasks');
    const unknown = welcomeTemplateFor('orbit.example.unknown');

    expect(tasks.starters).toEqual(['Plan my day', 'Add a reminder', 'Review overdue tasks']);
    expect(unknown.question).toBe('What would you like to work on?');
    expect(unknown.starters).toHaveLength(3);
    expect(WELCOME_POLICY).toEqual({ channelFirstOpen: true, userFirstChat: true });

    const content = buildWelcomeContent({
      channelName: 'Product design',
      pluginName: 'Tasks',
      template: tasks,
    });

    expect(content).toContain('#Product design');
    expect(content).toContain('Tasks is here for context.');
    expect(countQuestions(content)).toBe(1);
  });

  it('adds the channel purpose as one bounded line', () => {
    const template = welcomeTemplateFor(null);
    const content = buildWelcomeContent({
      channelName: 'Inbox',
      purpose: '  Keep\nthe inbox calm.  ',
      template,
    });

    expect(content).toContain('Welcome to #Inbox.');
    expect(content).toContain('Purpose: Keep the inbox calm.');
    expect(countQuestions(content)).toBe(1);
    expect(
      content.split('\n').filter((line) => line.startsWith('Purpose:'))
    ).toHaveLength(1);

    const clipped = buildWelcomeContent({
      channelName: 'Inbox',
      purpose: 'a'.repeat(400),
      template,
    });
    const line =
      clipped.split('\n').find((entry) => entry.startsWith('Purpose:')) ?? '';

    expect(line.length).toBeLessThanOrEqual(
      'Purpose: '.length + WELCOME_PURPOSE_MAX_LENGTH
    );
    expect(line.endsWith('…')).toBe(true);

    expect(
      buildWelcomeContent({ channelName: 'Inbox', purpose: null, template })
    ).not.toContain('Purpose:');
  });

  it('inserts one welcome row and keeps repeat opens idempotent', async () => {
    const store = createSqliteChatStore(db);
    const channel = await getChannelStore(db).createChannel(1, {
      name: 'Product design',
      pluginId: 'orbit.builtin.tasks',
    });
    const { conversationId } = await getChannelStore(db).getOrCreateChannelConversation(
      1,
      channel.id
    );

    const first = await ensureWelcomeMessage({
      store,
      userId: 1,
      conversationId,
      trigger: 'channel-first-open',
      channelName: channel.name,
      purpose: 'Keep design decisions in one place.',
      pluginId: channel.pluginId,
      pluginName: 'Tasks',
      aiConfigured: true,
    });

    expect(first?.kind).toBe('welcome');
    expect(first?.content).toContain('Purpose: Keep design decisions in one place.');
    expect(first?.welcome).toEqual({
      trigger: 'channel-first-open',
      starters: ['Plan my day', 'Add a reminder', 'Review overdue tasks'],
    });
    expect(first?.content).toContain('#Product design');
    expect(countQuestions(first?.content ?? '')).toBe(1);

    const second = await ensureWelcomeMessage({
      store,
      userId: 1,
      conversationId,
      trigger: 'channel-first-open',
      channelName: channel.name,
      pluginId: channel.pluginId,
      pluginName: 'Tasks',
      aiConfigured: true,
    });

    expect(second).toBeNull();
    expect(await store.listMessages(1, conversationId, 10)).toHaveLength(1);
  });

  it('never writes on a non-empty chat, an offline app, or a disabled policy', async () => {
    const store = createSqliteChatStore(db);
    const conversation = await store.createConversation(1, 'Saved chat', 'master');

    await store.addMessage(1, conversation.id, 'user', 'Existing message');

    expect(
      await ensureWelcomeMessage({
        store,
        userId: 1,
        conversationId: conversation.id,
        trigger: 'channel-first-open',
        aiConfigured: true,
      })
    ).toBeNull();

    const empty = await store.createConversation(1, 'Another chat', 'master');

    expect(
      await ensureWelcomeMessage({
        store,
        userId: 1,
        conversationId: empty.id,
        trigger: 'channel-first-open',
        aiConfigured: false,
      })
    ).toBeNull();

    expect(
      await ensureWelcomeMessage({
        store,
        userId: 1,
        conversationId: empty.id,
        trigger: 'user-first-chat',
        aiConfigured: true,
        policy: { channelFirstOpen: true, userFirstChat: false },
      })
    ).toBeNull();

    expect(await store.listMessages(1, empty.id, 10)).toEqual([]);
  });
});
