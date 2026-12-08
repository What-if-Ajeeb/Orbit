import type { AgentTool } from '@/engine/ai/tool-registry';
import { toolOk } from '@/engine/ai/tool-registry';

import {
  buildStatusOverview,
  deriveStatusScope,
  parseStatusScopeArg,
} from '@/engine/channels/status';

/**
 * Read-only channel status for the model. Returns digests only — never
 * message bodies or tool payloads — with the same caps as the deterministic
 * status answers. Scope resolution: an explicit `scope` wins; otherwise the
 * bound channel of the current conversation, then the asking specialist's
 * own channels, then everything (Master/Main).
 */
export const channelsStatusTool: AgentTool = {
  definition: {
    name: 'channels_status',
    description:
      'Read a compact status overview: per-channel digest summaries (open tasks, pending approvals, unread) with deep links. Digests only — no message bodies. Scope: "all", an agent id, or "channel:<channelId>"; omit to use the current thread context.',
    parameters: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          description:
            'Optional scope: "all", an agent id such as "research", or "channel:<channelId>".',
        },
        agentId: {
          type: 'string',
          description: 'Agent whose owned channels to summarize (channel/agent scopes).',
        },
        channelId: {
          type: 'string',
          description: 'Channel to summarize when scope is "channel".',
        },
      },
      additionalProperties: false,
    },
  },
  async execute({ db, userId, conversationId, agent }, args) {
    const explicit = parseStatusScopeArg({
      scope: args.scope,
      agentId: args.agentId,
      channelId: args.channelId,
    });
    const scope =
      explicit ??
      (await deriveStatusScope(db, userId, {
        agentId: agent?.id ?? null,
        conversationId: conversationId ?? null,
      }));
    const overview = await buildStatusOverview(db, userId, scope);

    return {
      content: toolOk({ overview }),
      trace: 'Checked channel status',
    };
  },
};

export const CHANNELS_STATUS_TOOLS: AgentTool[] = [channelsStatusTool];
