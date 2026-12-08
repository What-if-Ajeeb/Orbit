import type { AgentTool } from '@/engine/ai/tool-registry';
import { toolFail, toolOk } from '@/engine/ai/tool-registry';
import { redactSecrets, truncate } from '@/engine/permissions/redact';

import { getChannelStore } from '@/engine/channels/store';

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;
const MESSAGE_MAX_CHARS = 500;

/**
 * Read-only peek at a channel's most recent messages. Owner-gated in the
 * tool itself: only the agent that owns the channel (Master for unowned
 * channels) may peek, and only into that one channel. Deliberately not part
 * of the scoped-turn core set — bound/mention turns never gain it implicitly.
 */
export const channelPeekTool: AgentTool = {
  meta: { source: 'builtin' },
  definition: {
    name: 'channel_peek',
    description:
      'Read the most recent messages of a channel you own (max 20, secrets redacted). Only the owning agent may peek; defaults to the current channel.',
    parameters: {
      type: 'object',
      properties: {
        channelId: {
          type: 'string',
          description: 'Channel to peek at; defaults to the current conversation channel.',
        },
        limit: {
          type: 'integer',
          description: 'How many recent messages to return (1-20, default 10).',
        },
      },
      additionalProperties: false,
    },
  },
  async execute({ db, userId, conversationId, agent }, args) {
    const store = getChannelStore(db);
    const askingAgentId = agent?.id ?? 'master';
    const requestedChannelId =
      typeof args.channelId === 'string' && args.channelId.trim()
        ? args.channelId.trim()
        : null;

    let channelId = requestedChannelId;

    if (!channelId && conversationId) {
      channelId = await store.findChannelIdByConversationId(userId, conversationId);
    }

    if (!channelId) {
      return { content: toolFail('channel_peek needs a channel context.'), trace: '' };
    }

    const channel = await store.getChannel(userId, channelId);

    if (!channel || channel.archivedAt !== null) {
      return { content: toolFail('That channel is not available.'), trace: '' };
    }

    const ownerAgentId = channel.ownerAgentId ?? 'master';

    if (askingAgentId !== ownerAgentId) {
      return {
        content: toolFail(
          'channel_peek is only available to the agent that owns this channel.'
        ),
        trace: '',
      };
    }

    if (channel.conversationId === null) {
      return {
        content: toolOk({ channelId: channel.id, name: channel.name, messages: [] }),
        trace: 'Peeked at channel',
      };
    }

    const requestedLimit =
      typeof args.limit === 'number' && Number.isFinite(args.limit)
        ? Math.floor(args.limit)
        : DEFAULT_LIMIT;
    const limit = Math.min(Math.max(requestedLimit, 1), MAX_LIMIT);

    const rows = await db.getAllAsync<{
      role: string;
      content: string;
      created_at: number;
    }>(
      `SELECT role, content, created_at FROM messages
       WHERE conversation_id = ?
       ORDER BY id DESC LIMIT ?`,
      channel.conversationId,
      limit
    );

    return {
      content: toolOk({
        channelId: channel.id,
        name: channel.name,
        messages: rows.reverse().map((row) => ({
          role: row.role,
          content: truncate(redactSecrets(row.content), MESSAGE_MAX_CHARS),
          createdAt: row.created_at,
        })),
      }),
      trace: 'Peeked at channel',
    };
  },
};

export const CHANNEL_PEEK_TOOLS: AgentTool[] = [channelPeekTool];
