
import { useEffect } from 'react';

import { listChatProjectScopes, WORKSPACE_PROJECT_SCOPE } from '@/engine/chat/project-scopes';

import { useChatTaskDetail } from './useChatTaskDetail';
import { useChatScreenHooks } from './useChatScreenHooks';
import { useChatThreadLoad } from './useChatThreadLoad';
import type { useChatScreenDeps } from './useChatScreenDeps';

type Deps = ReturnType<typeof useChatScreenDeps>;
type ScreenHooks = ReturnType<typeof useChatScreenHooks>;

export function useChatTaskHooks({ deps, screen }: { deps: Deps; screen: ScreenHooks }) {
  const {
    activeConversation,
    addSheetOpen,
    agent,
    channel,
    conversationParam,
    db,
    historyParam,
    isChannelChat,
    isTaskDetail,
    loading,
    lockedConversationId,
    messages,
    markChannelRead,
    newParam,
    openConversation,
    openFromParam,
    pickInitial,
    prompt,
    promptStamp,
    refreshList,
    router,
    scopeAgentId,
    setProjectScopes,
    showAddMenu,
    setError,
    clearActive,
    adoptConversation,
    invalidateConversation,
    setLoading,
    setAiReady,
    setAiLabel,
    setWebSearchEnabled,
    store,
    updateConversation,
    user,
  } = deps;
  const { isSending, setActiveBuddy, setInput } = screen;

  const {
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
    setDetailMenuVisible,
    setRenameVisible,
    setSaveChannelVisible,
  } = useChatTaskDetail({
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
  });

  useChatThreadLoad({
    user,
    db,
    store,
    scopeAgentId,
    agentRole: agent.role,
    isSending,
    isTaskDetail,
    isChannelChat,
    lockedConversationId,
    prompt,
    promptStamp,
    conversationParam,
    newParam,
    historyParam,
    refreshList,
    openConversation,
    openFromParam,
    pickInitial,
    clearActive,
    adoptConversation,
    invalidateConversation,
    setActiveBuddy,
    setLoading,
    setError,
    setAiReady,
    setAiLabel,
    setWebSearchEnabled,
    setInput,
  });

  const activityUserId = user?.id ?? null;

  useEffect(() => {
    if (!showAddMenu || !addSheetOpen || activityUserId === null) {
      return;
    }

    let mounted = true;

    void listChatProjectScopes(db, activityUserId)
      .then((scopes) => {
        if (mounted) {
          setProjectScopes(scopes);
        }
      })
      .catch(() => {
        if (mounted) {
          setProjectScopes([WORKSPACE_PROJECT_SCOPE]);
        }
      });

    return () => {
      mounted = false;
    };
  }, [activityUserId, addSheetOpen, db, setProjectScopes, showAddMenu]);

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
    setDetailMenuVisible,
    setRenameVisible,
    setSaveChannelVisible,
  };
}
