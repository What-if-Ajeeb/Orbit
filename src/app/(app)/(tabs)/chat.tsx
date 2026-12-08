import { AgentChatView } from '@/components/AgentChatView';
import { ChatChannelsBar } from '@/components/chat/ChatChannelsBar';
import { MASTER_AGENT } from '@/engine/permissions/agents';

/**
 * Chats keeps one continuous master thread plus topic channels. Channels reuse
 * the same conversation engine and master-agent memory; the bar only changes
 * which persistent thread is open.
 */
export default function ChatScreen() {
  return (
    <AgentChatView
      agent={MASTER_AGENT}
      allowCreatorMode
      showAddMenu
      includeMainChannelIndex
      headerAccessory={<ChatChannelsBar />}
    />
  );
}
