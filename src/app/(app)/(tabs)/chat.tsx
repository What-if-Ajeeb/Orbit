import { AgentChatView } from '@/features/chat';
import { MASTER_AGENT } from '@/engine/permissions/agents';

/**
 * Chats keeps one continuous master thread plus topic channels. Channels reuse
 * the same conversation engine and master-agent memory; the conversation
 * manager in the top bar only changes which persistent thread is open.
 */
export default function ChatScreen() {
  return (
    <AgentChatView
      agent={MASTER_AGENT}
      allowCreatorMode
      showAddMenu
      includeMainChannelIndex
    />
  );
}
