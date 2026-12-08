import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getChannelStore } from '@/engine/channels/store';
import { createSqliteChatStore } from '@/engine/chat/chat-store';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { createPluginChannelPostHandler, type PluginChannelPostDeps } from '@/engine/plugins/channel-post-service';
import { channelPostStateKey, parseChannelPostState } from '@/engine/plugins/channel-posts';
import { MemoryPluginPersistence } from '@/engine/plugins/persistence';
import type { PluginManifest, PluginTrustLevel } from '@/engine/plugins/types';
import { makeManifest } from '@/engine/plugins/__tests__/helpers';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('@/engine/buddy/rewards', () => ({
  rewardChatMessage: vi.fn(async () => undefined),
}));

type TestDb = ReturnType<typeof openTestDatabase>;

let db: TestDb;

const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();
const QUIET_HOURS = { enabled: true, start: '22:00', end: '07:00' };

function channelManifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return makeManifest({
    pluginId: 'test.plugin',
    name: 'Test Plugin',
    permissions: ['notifications.post'],
    events: { emits: ['channel.post'], listens: [] },
    routes: [{ id: 'builds', screen: 'plugin-home', title: 'Builds' }],
    ...overrides,
  });
}

function createHandler(options: {
  manifest?: PluginManifest;
  trustLevel?: PluginTrustLevel;
  granted?: boolean;
  approveChannel?: boolean;
  persistence?: MemoryPluginPersistence;
  notify?: NonNullable<PluginChannelPostDeps['notify']>;
  resolveUserId?: () => Promise<number | null>;
}) {
  const manifest = options.manifest ?? channelManifest();
  const persistence = options.persistence ?? new MemoryPluginPersistence();
  const requestChannel = vi.fn(async () => options.approveChannel ?? true);
  const notify = options.notify ?? vi.fn(async () => true);
  const handler = createPluginChannelPostHandler({
    db,
    persistence,
    getPlugin: () => ({
      manifest,
      trustLevel: options.trustLevel ?? 'local',
    }),
    hasPostPermission: () => options.granted ?? true,
    resolveUserId: options.resolveUserId ?? (async () => 1),
    requestChannel,
    loadSettings: async () => ({ quietHours: QUIET_HOURS }),
    notify,
    now: () => NOW,
  });

  return { handler, requestChannel, notify, persistence };
}

function postEvent(
  overrides: Partial<{ title: string; body: string; url?: string }> = {}
) {
  return {
    name: 'channel.post' as const,
    payload: {
      title: 'Build finished',
      body: 'Release 42 is ready.',
      url: '/plugin/test.plugin?screen=builds',
      ...overrides,
    },
    origin: 'test.plugin',
    timestamp: NOW,
  };
}

describe('plugin channel post service', () => {
  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      NOW
    );
  });

  afterEach(() => {
    db.close();
  });

  it('asks once, creates a bound channel and posts a plain assistant row', async () => {
    const { handler, requestChannel, notify } = createHandler({});

    await handler(postEvent());

    const channels = getChannelStore(db);
    const channel = await channels.findChannelByPluginId(1, 'test.plugin');
    expect(channel).not.toBeNull();
    expect(channel?.name).toBe('Test Plugin');
    expect(requestChannel).toHaveBeenCalledTimes(1);
    expect(requestChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        pluginId: 'test.plugin',
        channelName: 'Test Plugin',
        permissions: [],
      })
    );

    const conversation = await channels.getOrCreateChannelConversation(1, channel!.id);
    const messages = await createSqliteChatStore(db).listMessages(
      1,
      conversation.conversationId
    );

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      role: 'assistant',
      content: 'Release 42 is ready.',
      kind: 'plugin_post',
      pluginId: 'test.plugin',
      pluginPost: {
        title: 'Build finished',
        url: '/plugin/test.plugin?screen=builds',
      },
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        pluginId: 'test.plugin',
        channelId: channel!.id,
        title: 'Build finished',
        body: 'Release 42 is ready.',
        url: '/plugin/test.plugin?screen=builds',
        quietHours: QUIET_HOURS,
      })
    );
  });

  it('dedupes identical posts for an hour without prompting again', async () => {
    const { handler, requestChannel } = createHandler({});

    await handler(postEvent());
    await handler(postEvent());

    const channel = await getChannelStore(db).findChannelByPluginId(
      1,
      'test.plugin'
    );
    const conversation = await getChannelStore(db).getOrCreateChannelConversation(
      1,
      channel!.id
    );
    expect(
      await createSqliteChatStore(db).listMessages(1, conversation.conversationId)
    ).toHaveLength(1);
    expect(requestChannel).toHaveBeenCalledTimes(1);
  });

  it('cap the number of posts per hour', async () => {
    const persistence = new MemoryPluginPersistence();
    let now = NOW;
    const requestChannel = vi.fn(async () => true);
    const handler = createPluginChannelPostHandler({
      db,
      persistence,
      getPlugin: () => ({ manifest: channelManifest(), trustLevel: 'local' }),
      hasPostPermission: () => true,
      resolveUserId: async () => 1,
      requestChannel,
      now: () => now,
    });

    for (let index = 0; index < 7; index += 1) {
      await handler(
        postEvent({ title: `Update ${index}`, body: `Body ${index}` })
      );
      now += 1_000;
    }

    const channel = await getChannelStore(db).findChannelByPluginId(
      1,
      'test.plugin'
    );
    const conversation = await getChannelStore(db).getOrCreateChannelConversation(
      1,
      channel!.id
    );
    expect(
      await createSqliteChatStore(db).listMessages(1, conversation.conversationId)
    ).toHaveLength(6);
  });

  it('remembers a declined channel request and never asks again', async () => {
    const { handler, requestChannel, persistence } = createHandler({
      approveChannel: false,
    });

    await handler(postEvent());

    expect(requestChannel).toHaveBeenCalledTimes(1);
    expect(await getChannelStore(db).findChannelByPluginId(1, 'test.plugin')).toBeNull();
    const state = parseChannelPostState(
      await persistence.getMeta(channelPostStateKey(1, 'test.plugin'))
    );
    expect(state.declinedAt).toBe(NOW);

    await handler(postEvent({ title: 'Second', body: 'Second body' }));
    expect(requestChannel).toHaveBeenCalledTimes(1);
  });

  it('posts into an existing channel without prompting and respects mute', async () => {
    const channels = getChannelStore(db);
    const channel = await channels.createChannel(1, {
      name: 'CI',
      pluginId: 'test.plugin',
      icon: 'terminal-outline',
    });
    const { handler, requestChannel } = createHandler({});

    await handler(postEvent());

    expect(requestChannel).not.toHaveBeenCalled();
    const conversation = await channels.getOrCreateChannelConversation(1, channel.id);
    expect(
      await createSqliteChatStore(db).listMessages(1, conversation.conversationId)
    ).toHaveLength(1);

    await channels.setChannelMuted(1, channel.id, true);
    await handler(postEvent({ title: 'Muted', body: 'Muted body' }));

    expect(
      await createSqliteChatStore(db).listMessages(1, conversation.conversationId)
    ).toHaveLength(1);
  });

  it('never recreates an archived channel silently', async () => {
    const channels = getChannelStore(db);
    const channel = await channels.createChannel(1, {
      name: 'CI',
      pluginId: 'test.plugin',
    });
    const { handler, requestChannel } = createHandler({});

    await handler(postEvent());
    await channels.archiveChannel(1, channel.id);
    await handler(postEvent({ title: 'After archive', body: 'Body' }));

    expect(requestChannel).not.toHaveBeenCalled();
    expect(await channels.findChannelByPluginId(1, 'test.plugin')).toBeNull();
  });

  it('ignores posts without a grant, without a plugin, or without a user', async () => {
    const missing = createHandler({ granted: false });
    await missing.handler(postEvent());
    expect(missing.requestChannel).not.toHaveBeenCalled();

    const noUser = createHandler({ resolveUserId: async () => null });
    await noUser.handler(postEvent());
    expect(noUser.requestChannel).not.toHaveBeenCalled();

    const handler = createPluginChannelPostHandler({
      db,
      persistence: new MemoryPluginPersistence(),
      getPlugin: () => null,
      hasPostPermission: () => true,
      resolveUserId: async () => 1,
      requestChannel: vi.fn(async () => true),
    });
    await handler(postEvent());
    expect(await getChannelStore(db).findChannelByPluginId(1, 'test.plugin')).toBeNull();
  });

  it('ignores posts whose payload does not survive validation', async () => {
    const { handler, requestChannel } = createHandler({});

    await handler(postEvent({ title: '', body: 'Body' }));
    await handler(postEvent({ title: 'Title', body: 'x'.repeat(501) }));

    expect(requestChannel).not.toHaveBeenCalled();
  });
});
