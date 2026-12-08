import type { SQLiteDatabase } from 'expo-sqlite';

import { getChatStore } from '@/engine/chat/chat';
import { getChannelStore } from '@/engine/channels/store';
import type { MonitorSettings } from '@/engine/monitoring/types';

import type { OrbitEvent } from '@/engine/plugins/events';
import type { PluginPersistence } from '@/engine/plugins/persistence';
import type { PluginManifest, PluginTrustLevel } from '@/engine/plugins/types';
import {
  channelPostKey,
  channelPostStateKey,
  evaluateChannelPost,
  normalizePluginChannelPost,
  parseChannelPostState,
  pluginPostRouteIds,
  recordChannelPost,
  type PluginChannelPost,
} from '@/engine/plugins/channel-posts';

type PluginRecordLike = {
  manifest: PluginManifest;
  trustLevel: PluginTrustLevel;
};

export type PluginChannelPostDeps = {
  db: SQLiteDatabase;
  persistence: Pick<PluginPersistence, 'getMeta' | 'setMeta'>;
  getPlugin: (pluginId: string) => PluginRecordLike | null;
  hasPostPermission: (pluginId: string) => boolean;
  resolveUserId: () => Promise<number | null>;
  requestChannel: (input: {
    pluginId: string;
    pluginName: string;
    trustLevel: PluginTrustLevel;
    channelName: string;
    permissions: [];
    reason: string;
  }) => Promise<boolean>;
  loadSettings?: () => Promise<Pick<MonitorSettings, 'quietHours'>>;
  notify?: (input: {
    pluginId: string;
    channelId: string;
    conversationId: number;
    title: string;
    body: string;
    url: string | null;
    quietHours?: MonitorSettings['quietHours'];
    now: number;
  }) => Promise<boolean>;
  now?: () => number;
};

/**
 * Host side of `channel.post`. Everything here is local: the plugin's role is
 * limited to one validated title/body pair, the bound channel is looked up by
 * user, and the assistant row is written directly without running the agent.
 *
 * Consent is per user + plugin. A missing channel prompts once; a decline is
 * remembered, and a previously created channel that was archived is never
 * recreated silently.
 */
export function createPluginChannelPostHandler(
  deps: PluginChannelPostDeps
): (event: OrbitEvent<'channel.post'>) => Promise<void> {
  const inFlight = new Set<string>();

  return async function handleChannelPost(event) {
    const pluginId = event.origin;

    if (!pluginId || pluginId === 'system') {
      return;
    }

    const record = deps.getPlugin(pluginId);

    if (!record || !deps.hasPostPermission(pluginId)) {
      return;
    }

    const post = normalizePluginChannelPost(
      event.payload,
      pluginId,
      pluginPostRouteIds(record.manifest)
    );

    if (!post) {
      return;
    }

    let userId: number | null;

    try {
      userId = await deps.resolveUserId();
    } catch (error) {
      console.warn('Could not resolve the user for a plugin post.', error);
      return;
    }

    if (userId === null) {
      return;
    }

    const key = channelPostStateKey(userId, pluginId);

    if (inFlight.has(key)) {
      return;
    }

    inFlight.add(key);

    try {
      await deliver({
        db: deps.db,
        persistence: deps.persistence,
        pluginId,
        pluginName: record.manifest.name,
        trustLevel: record.trustLevel,
        userId,
        post,
        now: deps.now?.() ?? Date.now(),
        deps,
      });
    } catch (error) {
      console.warn('Could not deliver a plugin channel post.', error);
    } finally {
      inFlight.delete(key);
    }
  };
}

async function deliver(input: {
  db: SQLiteDatabase;
  persistence: Pick<PluginPersistence, 'getMeta' | 'setMeta'>;
  pluginId: string;
  pluginName: string;
  trustLevel: PluginTrustLevel;
  userId: number;
  post: PluginChannelPost;
  now: number;
  deps: PluginChannelPostDeps;
}): Promise<void> {
  const { db, persistence, pluginId, pluginName, userId, post, now, deps } = input;
  const stateKey = channelPostStateKey(userId, pluginId);
  let state = parseChannelPostState(await persistence.getMeta(stateKey));
  const dedupeKey = channelPostKey(post);

  if (evaluateChannelPost(state, now, dedupeKey) !== 'ok') {
    return;
  }

  const channels = getChannelStore(db);
  let channel = await channels.findChannelByPluginId(userId, pluginId);

  if (channel && state.channelId !== channel.id) {
    // Remember the binding so archiving it later never triggers a new prompt.
    state = { ...state, channelId: channel.id };
    await persistence.setMeta(stateKey, JSON.stringify(state));
  }

  if (channel?.muted) {
    return;
  }

  if (!channel) {
    // The user declined before, or the channel they approved was archived.
    if (state.declinedAt !== null || state.channelId !== null) {
      return;
    }

    const channelName = await channels.suggestChannelName(userId, pluginName);
    const approved = await deps.requestChannel({
      pluginId,
      pluginName,
      trustLevel: input.trustLevel,
      channelName,
      permissions: [],
      reason: `${pluginName} wants to post updates in Orbit. Create a channel for it?`,
    });

    if (!approved) {
      await persistence.setMeta(
        stateKey,
        JSON.stringify({ ...state, declinedAt: now })
      );
      return;
    }

    channel = await channels.createChannel(userId, {
      name: channelName,
      pluginId,
      icon: 'megaphone-outline',
    });
    state = { ...state, channelId: channel.id };
    await persistence.setMeta(stateKey, JSON.stringify(state));
  }

  const opened = await channels.getOrCreateChannelConversation(userId, channel.id);

  await getChatStore(db).addMessage(
    userId,
    opened.conversationId,
    'assistant',
    post.body,
    [],
    [],
    {
      kind: 'plugin_post',
      pluginId,
      pluginPost: { title: post.title, url: post.url },
    }
  );

  await persistence.setMeta(
    stateKey,
    JSON.stringify(recordChannelPost(state, now, dedupeKey))
  );

  try {
    await channels.refreshChannelDigest(userId, channel.id, now);
  } catch (error) {
    console.warn('Could not refresh the channel digest after a plugin post.', error);
  }

  if (deps.notify) {
    try {
      const settings = await deps.loadSettings?.();
      await deps.notify({
        pluginId,
        channelId: channel.id,
        conversationId: opened.conversationId,
        title: post.title,
        body: post.body,
        url: post.url,
        quietHours: settings?.quietHours,
        now,
      });
    } catch (error) {
      console.warn('Could not present the plugin post notification.', error);
    }
  }
}
