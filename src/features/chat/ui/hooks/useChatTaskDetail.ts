import type { Href, useRouter } from 'expo-router';
import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { AppState } from 'react-native';

import {
  channelBindingFor,
  pluginIcon,
} from '@/features/channels';
import type { AgentIdentity } from '@/engine/permissions/index';
import { permissionManager } from '@/engine/permissions/index';
import type { ChatMessage, ChatStore, Conversation } from '@/engine/chat/chat';

import type { ChannelChatHeader } from '../AgentChatView.types';
import { CHANNEL_SINGLE_THREAD_MESSAGE } from '../chatViewHelpers';

type Router = ReturnType<typeof useRouter>;

type UseChatTaskDetailOptions = {
  user: { id: number; name: string } | null;
  agent: AgentIdentity;
  router: Router;
  store: ChatStore;
  channel: ChannelChatHeader | null;
  activeConversation: Conversation | null;
  updateConversation: (conversation: Conversation) => void;
  setError: Dispatch<SetStateAction<string | null>>;
  isChannelChat: boolean;
  isSending: boolean;
  historyParam?: string;
  promptStamp?: string;
  markChannelRead: (channelId: string, readAt?: number) => Promise<void>;
  loading: boolean;
  messages: ChatMessage[];
};

export function useChatTaskDetail({
  user,
  agent,
  router,
  store,
  channel,
  activeConversation,
  updateConversation,
  setError,
  isChannelChat,
  isSending,
  historyParam,
  promptStamp,
  markChannelRead,
  loading,
  messages,
}: UseChatTaskDetailOptions) {
  const [detailMenuVisible, setDetailMenuVisible] = useState(false);
  const [chatMenuVisible, setChatMenuVisible] = useState(false);
  const [renameVisible, setRenameVisible] = useState(false);
  const [saveChannelVisible, setSaveChannelVisible] = useState(false);
  const [historyManualOpen, setHistoryManualOpen] = useState(false);
  const [historyDismissedKey, setHistoryDismissedKey] = useState<string | null>(null);
  const [agentStopped, setAgentStopped] = useState(false);

  const activeTitle = activeConversation?.title ?? 'New chat';
  const historyNavKey = historyParam ? `${promptStamp ?? ''}|${historyParam}` : null;
  const historyOpen =
    !isChannelChat &&
    (historyManualOpen || (historyNavKey !== null && historyDismissedKey !== historyNavKey));
  const canSaveAsChannel =
    activeConversation !== null &&
    agent.role === 'master' &&
    !isChannelChat &&
    !isSending &&
    (activeConversation.messageCount ?? 0) > 0;
  const channelBinding = channel
    ? channelBindingFor(
        channel,
        channel.pluginId
          ? [
              {
                id: channel.pluginId,
                name: channel.pluginName ?? channel.pluginId,
                icon: pluginIcon(channel.pluginIcon),
              },
            ]
          : []
      )
    : null;
  const channelBindingHref =
    channelBinding && channelBinding.kind !== 'agent'
      ? (`/plugin/${encodeURIComponent(channelBinding.id)}` as Href)
      : null;

  const activityUserId = user?.id ?? null;

  useEffect(() => {
    if (activityUserId === null) {
      return;
    }

    let mounted = true;

    const refresh = async () => {
      try {
        const state = permissionManager.getState();

        if (mounted) {
          setAgentStopped(state.stoppedAgents.includes(agent.id));
        }
      } catch {
        // Agent state is supplementary; a failed read must not break the chat.
      }
    };

    void refresh();
    const unsubscribe = permissionManager.subscribe(() => {
      void refresh();
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [agent.id, activityUserId]);

  useEffect(() => {
    if (!channel?.id) {
      return;
    }

    const markRead = () => {
      if (AppState.currentState === 'active') {
        void markChannelRead(channel.id).catch(() => {
          // Read markers are best effort; they should not break chat.
        });
      }
    };

    markRead();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        markRead();
      }
    });

    return () => subscription.remove();
  }, [channel?.id, markChannelRead]);

  useEffect(() => {
    if (!channel?.id || loading || messages.length === 0) {
      return;
    }

    const last = messages[messages.length - 1];
    const createdAt = last?.createdAt ?? Date.now();
    void markChannelRead(channel.id, createdAt).catch(() => {
      // Ignore read-marker failures; the next focus/open will retry.
    });
  }, [channel?.id, loading, markChannelRead, messages]);

  const closeHistoryPanel = useCallback(() => {
    setHistoryManualOpen(false);

    if (historyNavKey !== null) {
      setHistoryDismissedKey(historyNavKey);
    }
  }, [historyNavKey]);

  const openHistory = useCallback(() => {
    if (isChannelChat) {
      setError(CHANNEL_SINGLE_THREAD_MESSAGE);
      return;
    }

    setHistoryManualOpen(true);
  }, [isChannelChat, setError]);

  const openChatMenu = useCallback(() => {
    setChatMenuVisible(true);
  }, []);

  const closeChatMenu = useCallback(() => {
    setChatMenuVisible(false);
  }, []);

  const openRenameDialog = useCallback(() => {
    setChatMenuVisible(false);
    setRenameVisible(true);
  }, []);

  const openSaveAsChannel = useCallback(() => {
    setChatMenuVisible(false);
    setSaveChannelVisible(true);
  }, []);

  const openAgentTools = useCallback(() => {
    setChatMenuVisible(false);
    router.push(`/agents/${encodeURIComponent(agent.id)}/tools` as Href);
  }, [agent.id, router]);

  const saveRename = useCallback(
    async (title: string) => {
      setRenameVisible(false);

      if (!activeConversation || !user) {
        return;
      }

      try {
        const updated = await store.renameConversation(user.id, activeConversation.id, title);
        updateConversation(updated);
        setError(null);
      } catch {
        setError('Could not rename that chat. Try again.');
      }
    },
    [activeConversation, setError, store, updateConversation, user]
  );

  return {
    activeTitle,
    agentStopped,
    canSaveAsChannel,
    channelBinding,
    channelBindingHref,
    chatMenuVisible,
    closeChatMenu,
    closeHistoryPanel,
    detailMenuVisible,
    historyOpen,
    openAgentTools,
    openChatMenu,
    openHistory,
    openRenameDialog,
    openSaveAsChannel,
    renameVisible,
    saveChannelVisible,
    saveRename,
    setChatMenuVisible,
    setDetailMenuVisible,
    setRenameVisible,
    setSaveChannelVisible,
  };
}
