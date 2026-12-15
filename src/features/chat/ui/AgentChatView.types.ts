import type Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';

import type { AgentTask } from '@/engine/agent-runtime/types';
import type { BuddySoul } from '@/engine/buddy/soul';
import type { ChatMessage } from '@/engine/chat/chat';
import type { ChatTurnFailure } from '@/engine/chat/chat-turn';
import type { AgentIdentity } from '@/engine/permissions/index';

import type { ThreadMeta } from './threadRunMeta';

export type TaskDetailAction = {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: 'default' | 'success' | 'danger';
  disabled?: boolean;
  onPress: () => void;
};

export type TaskDetailHeaderInfo = {
  title: string;
  status: string;
  conversationId: number | null;
  task?: AgentTask | null;
  onBack?: () => void;
  onMenu?: () => void;
  /** User-owned finalization actions, rendered in the task menu. */
  actions?: readonly TaskDetailAction[];
};

export type BuddySoulState = BuddySoul & { buddyId: string };

export type ChannelChatHeader = {
  id: string;
  name: string;
  purpose?: string | null;
  pluginId?: string | null;
  pluginIcon?: string | null;
  onlyBoundPluginTools?: boolean;
  ownerAgentId?: string | null;
  conversationId: number;
  pluginName: string | null;
};

export type AgentChatViewProps = {
  agent: AgentIdentity;
  /** Conversation scope. Defaults to the agent id; master chat uses `master`. */
  agentId?: string | null;
  allowCreatorMode?: boolean;
  /** Master chat exposes the composer add menu; specialist chats stay unchanged. */
  showAddMenu?: boolean;
  /** Task detail reuses the same conversation engine with a task-specific header. */
  detail?: TaskDetailHeaderInfo | null;
  /** Channels lock one persistent conversation and use a Slack-style header. */
  channel?: ChannelChatHeader | null;
  /** Main chat only: include the compact named-channel index in prompt context. */
  includeMainChannelIndex?: boolean;
  /** Chats and channels render the topic switcher under the header row. */
  headerAccessory?: ReactNode;
};

export type ChatRow = {
  message: ChatMessage;
  failure: ChatTurnFailure | null;
  showActions: boolean;
  streaming: boolean;
  suggestions: string[];
} & ThreadMeta;

export type ChatListRowProps = {
  item: ChatRow;
  structured: boolean;
  task: AgentTask | null;
  /** Captured on mount so later row updates never cut an arrival animation. */
  animateIn?: boolean;
  onRetry: () => void;
  onEdit: (message: ChatMessage) => void;
  onRegenerate: () => void;
  onFeedback: (message: ChatMessage, feedback: 'like' | 'dislike') => void;
  onSuggestion: (prompt: string) => void;
};
