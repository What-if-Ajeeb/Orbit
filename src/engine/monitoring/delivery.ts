import type { SQLiteDatabase } from 'expo-sqlite';

import { getChatStore } from '@/engine/chat/chat';
import { getChannelStore } from '@/engine/channels/store';
import { channelNameKey, fitChannelName } from '@/engine/channels/types';
import type { ChatMessage } from '@/engine/chat/chat-store';

export const MONITOR_CHANNEL_NAME = 'Orbit Monitor';

/**
 * Local delivery only. Monitoring never calls the agent: it writes clearly
 * labelled assistant rows into one dedicated channel so alerts stay auditable.
 */
export async function ensureMonitorConversation(
  db: SQLiteDatabase,
  userId: number
): Promise<{ channelId: string; conversationId: number }> {
  const channels = getChannelStore(db);
  const existing = (await channels.listChannels(userId))
    .filter((channel) => channelNameKey(channel.name) === channelNameKey(MONITOR_CHANNEL_NAME))
    .sort((a, b) => a.createdAt - b.createdAt)[0];
  const channel =
    existing ??
    (await channels.createChannel(userId, {
      name: fitChannelName(await channels.suggestChannelName(userId, MONITOR_CHANNEL_NAME)),
      pluginId: null,
    }));
  const opened = await channels.getOrCreateChannelConversation(userId, channel.id);

  return { channelId: channel.id, conversationId: opened.conversationId };
}

export async function deliverMonitorMessage(input: {
  db: SQLiteDatabase;
  userId: number;
  content: string;
  kind: 'brief' | 'alert';
  now: number;
  aiGenerated?: boolean;
}): Promise<ChatMessage> {
  const { db, userId, content, kind } = input;
  const { conversationId } = await ensureMonitorConversation(db, userId);

  return getChatStore(db).addMessage(
    userId,
    conversationId,
    'assistant',
    content,
    [],
    [],
    {
      kind,
      agentId: 'master',
      ...(input.aiGenerated === true ? { aiGenerated: true } : {}),
      // Monitoring rows must never create a gone-quiet loop for themselves.
      expectsReply: false,
    }
  );
}
