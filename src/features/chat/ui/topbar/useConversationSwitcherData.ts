import type { Channel, Scope } from '@/engine/channels';
import type { Conversation } from '@/engine/chat/chat';
import { useChannelDigests, useChannels } from '@/features/channels';
import { useScope } from '@/features/navigation';
import { formatRelative } from '@/shared/utils/dates';

export type SwitcherChannel = {
  id: string;
  name: string;
  subtitle: string | null;
  unread: boolean;
  selected: boolean;
  icon: Channel['icon'];
  pluginId: string | null;
};

export type SwitcherHistory = {
  id: number;
  title: string;
  dateLabel: string;
};

export type ConversationSwitcherData = {
  mainSelected: boolean;
  channels: SwitcherChannel[];
  history: SwitcherHistory[];
  scope: Scope;
  setScope: (scope: Scope) => void;
  agentModelLabel: string;
};

const RECENT_LIMIT = 3;

/** Read-only projection for the Conversation Manager sheet. */
export function useConversationSwitcherData({
  conversations,
  activeId,
  agentName,
  modelName,
}: {
  conversations: readonly Conversation[];
  activeId: number | null;
  agentName: string;
  modelName?: string | null;
}): ConversationSwitcherData {
  const { channels } = useChannels();
  const { scope, setScope } = useScope();
  const mainSelected = scope.kind !== 'channel';
  // Purpose wins over the stored digest; only channels without one pay for a
  // digest read, which keeps the sheet cheap on a long channel list.
  const digests = useChannelDigests(
    channels.filter((channel) => !channel.purpose?.trim())
  );
  const projected = channels
    .filter((channel) => channel.archivedAt === null)
    .map(
      (channel): SwitcherChannel => ({
        id: channel.id,
        name: channel.name,
        subtitle: channel.purpose?.trim() || digests[channel.id] || null,
        unread: channel.unread && !channel.muted,
        selected: scope.kind === 'channel' && scope.channelId === channel.id,
        icon: channel.icon,
        pluginId: channel.pluginId,
      })
    );
  const history = conversations
    .filter(
      (conversation) =>
        conversation.channelId === null &&
        conversation.id !== activeId &&
        conversation.messageCount > 0
    )
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, RECENT_LIMIT)
    .map((conversation) => ({
      id: conversation.id,
      title: conversation.title,
      dateLabel: formatRelative(conversation.updatedAt),
    }));

  return {
    mainSelected,
    channels: projected,
    history,
    scope,
    setScope,
    agentModelLabel: `${agentName}${modelName?.trim() ? ` · ${modelName.trim()}` : ''}`,
  };
}
