import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getChatStore } from '@/engine/chat/chat';
import {
  WORKSPACE_PROJECT_SCOPE,
  type ChatProjectScope,
} from '@/engine/chat/project-scopes';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import { useConversationState } from '@/features/chat/hooks/useConversationState';
import { makeStyles } from '@/features/chat/ui/AgentChatView.styles';
import type { AgentChatViewProps } from '@/features/chat/ui/AgentChatView.types';
import { useChannels } from '@/features/channels';
import { useBottomContentInset } from '@/features/navigation';
import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useSession } from '@/platform/auth/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useAppTheme, useStyles } from '@/shared/theme/context';

export function useChatScreenDeps(props: AgentChatViewProps) {
  const {
    agent,
    agentId,
    channel = null,
    detail = null,
    showAddMenu = false,
    allowCreatorMode = false,
  } = props;
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const db = useSQLiteContext();
  const store = getChatStore(db);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useBottomContentInset();
  const { user } = useSession();
  const { open: openSidebar } = useSidebar();
  const { layout: responsive } = useTabletLayout();
  const { channels, markChannelRead, saveConversationAsChannel } = useChannels();

  const isLandscape = responsive.layoutWidth > responsive.layoutHeight;
  const scopeAgentId = agentId ?? agent.id;
  const isChannelChat = channel !== null;
  const lockedConversationId = detail?.conversationId ?? channel?.conversationId ?? null;
  const isTaskDetail = detail !== null;
  const {
    prompt,
    t: promptStamp,
    c: conversationParam,
    n: newParam,
    h: historyParam,
  } = useLocalSearchParams<{ prompt?: string; t?: string; c?: string; n?: string; h?: string }>();
  const {
    activeId,
    activeIdRef,
    conversations,
    messages,
    mergeMessages,
    loadOlderMessages,
    notice: conversationNotice,
    refreshList,
    openConversation,
    openFromParam,
    startNewChat: startNewChatState,
    adoptConversation,
    updateConversation,
    removeConversation: removeStoredConversation,
    pickInitial,
    clearActive,
    setMessages,
    setNotice,
    invalidate: invalidateConversation,
  } = useConversationState({
    store,
    userId: user?.id ?? null,
    scopeKey: scopeAgentId,
  });
  const activeConversation = conversations.find((item) => item.id === activeId) ?? null;
  const [mountedAt] = useState(() => Date.now());
  const reducedMotion = useReducedMotion();
  const [loading, setLoading] = useState(true);
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [aiLabel, setAiLabel] = useState('Local mode');
  const [error, setError] = useState<string | null>(null);
  const [creatorMode, setCreatorMode] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(true);
  const [selectedProject, setSelectedProject] = useState<ChatProjectScope | null>(null);
  const [projectScopes, setProjectScopes] = useState<ChatProjectScope[]>([
    WORKSPACE_PROJECT_SCOPE,
  ]);

  return {
    addSheetOpen,
    activeConversation,
    activeId,
    activeIdRef,
    adoptConversation,
    agent,
    aiLabel,
    aiReady,
    allowCreatorMode,
    attachments,
    bottomInset,
    channel,
    channels,
    clearActive,
    colors,
    conversationNotice,
    conversationParam,
    conversations,
    creatorMode,
    db,
    detail,
    error,
    historyParam,
    headerAccessory: props.headerAccessory ?? null,
    includeMainChannelIndex: props.includeMainChannelIndex ?? false,
    insets,
    invalidateConversation,
    isChannelChat,
    isLandscape,
    isTaskDetail,
    loading,
    lockedConversationId,
    markChannelRead,
    messages,
    mergeMessages,
    loadOlderMessages,
    mountedAt,
    newParam,
    openConversation,
    openFromParam,
    openSidebar,
    pickInitial,
    projectScopes,
    prompt,
    promptStamp,
    reducedMotion,
    refreshList,
    removeStoredConversation,
    responsive,
    router,
    saveConversationAsChannel,
    scopeAgentId,
    selectedProject,
    setAddSheetOpen,
    setAiLabel,
    setAiReady,
    setAttachments,
    setCreatorMode,
    setError,
    setLoading,
    setMessages,
    setNotice,
    setProjectScopes,
    setSelectedProject,
    setWebSearchEnabled,
    showAddMenu,
    startNewChatState,
    store,
    styles,
    updateConversation,
    user,
    webSearchEnabled,
  };
}
