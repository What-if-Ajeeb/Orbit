import { normalizeChannelOwnerAgentId } from '@/engine/channels/index';
import { MCP_PLUGIN_PREFIX } from '@/engine/plugins/mcp-bridge';
import { channelOwnerAgent } from '@/engine/permissions/agents';

import { pluginIcon, type ChannelPluginOption } from '@/features/channels/ui/useChannelPlugins';

export type ChannelBindingKind = 'agent' | 'plugin' | 'mcp';

/**
 * What a channel is connected to. A channel binds to at most one thing:
 * `ownerAgentId` for an agent, or `pluginId` for a plugin / MCP server.
 */
export type ChannelBinding = {
  kind: ChannelBindingKind;
  id: string;
  name: string;
  icon: ChannelPluginOption['icon'];
};

/** MCP servers are ordinary plugins whose ids use the `mcp.server.` prefix. */
export function isMcpPluginId(pluginId: string | null | undefined): boolean {
  return typeof pluginId === 'string' && pluginId.startsWith(MCP_PLUGIN_PREFIX);
}

/** Readable fallback name when an MCP integration is not in the snapshot. */
export function mcpServerLabel(pluginId: string): string {
  const slug = pluginId.startsWith(MCP_PLUGIN_PREFIX)
    ? pluginId.slice(MCP_PLUGIN_PREFIX.length)
    : pluginId;
  const words = slug.replace(/[-_.]+/g, ' ').trim();

  return words ? words : 'MCP server';
}

/**
 * Resolves the single binding a channel shows. The agent wins when legacy data
 * has both columns set, matching the picker's one-choice model.
 */
export function channelBindingFor(
  channel: { ownerAgentId?: string | null; pluginId?: string | null },
  plugins: readonly ChannelPluginOption[]
): ChannelBinding | null {
  const ownerAgentId = normalizeChannelOwnerAgentId(channel.ownerAgentId);

  if (ownerAgentId) {
    const agent = channelOwnerAgent(ownerAgentId);

    return {
      kind: 'agent',
      id: agent.id,
      name: agent.name,
      icon: pluginIcon(agent.icon),
    };
  }

  const pluginId = channel.pluginId?.trim() ?? '';

  if (!pluginId) {
    return null;
  }

  const option = plugins.find((plugin) => plugin.id === pluginId);

  if (isMcpPluginId(pluginId)) {
    return {
      kind: 'mcp',
      id: pluginId,
      name: option?.name ?? mcpServerLabel(pluginId),
      icon: option?.icon ?? 'server-outline',
    };
  }

  return {
    kind: 'plugin',
    id: pluginId,
    name: option?.name ?? pluginId,
    icon: option?.icon ?? 'extension-puzzle-outline',
  };
}
