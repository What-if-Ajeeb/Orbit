import type { AgentChatViewProps } from '@/features/chat/ui/AgentChatView.types';
import { ChatScreen } from '@/features/chat/ui/thread/ChatScreen';

export type {
  ChannelChatHeader,
  TaskDetailAction,
  TaskDetailHeaderInfo,
} from '@/features/chat/ui/AgentChatView.types';

export function AgentChatView(props: AgentChatViewProps) {
  return <ChatScreen {...props} />;
}
