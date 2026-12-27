
import { useCallback, useEffect, useMemo } from 'react';

import { setBuddyTyping } from '@/engine/buddy/runtime-state';

import { usePluginMentions } from '@/features/chat/hooks/usePluginMentions';

import { useChatDraft } from '@/features/chat/hooks/useChatDraft';

import { type ChatMessage } from '@/engine/chat/chat';

import {
  formatPluginMentionNotice,
  pluginChatPrompt,
  resolvePluginMentions,
} from '@/engine/plugins/mentions';

import { useVoiceInput } from '@/platform/voice/voice-input';

import { useChatBuddy } from './useChatBuddy';
import { useChatScroll } from './useChatScroll';
import { useChatSend } from './useChatSend';
import { useChatSuggestions } from './useChatSuggestions';

import type { useChatScreenDeps } from './useChatScreenDeps';

type Deps = ReturnType<typeof useChatScreenDeps>;

export function useChatScreenHooks(options: Deps) {
  const {
    activeId, activeIdRef, agent, allowCreatorMode, attachments, channel,
    channels, creatorMode, db, includeMainChannelIndex, isTaskDetail, messages,
    reducedMotion, refreshList, responsive, scopeAgentId, selectedProject, setAiLabel,
    setAiReady, setAttachments, setMessages, mergeMessages, store, user, adoptConversation,
  } = options;

  const { draft: input, setDraft: setInput, clearDraft } = useChatDraft(
    user?.id ?? 0,
    scopeAgentId,
    activeId
  );
  useEffect(() => {
    setBuddyTyping(input.trim().length > 0);
    return () => setBuddyTyping(false);
  }, [input]);
  const mentionCandidates = usePluginMentions();
  const mentionResolution = useMemo(
    () => resolvePluginMentions(input, mentionCandidates),
    [input, mentionCandidates]
  );
  const mentionNotice = formatPluginMentionNotice(mentionResolution.unresolved);
  const pluginStarter = useMemo(() => {
    const plugin = mentionCandidates.find(
      (candidate) => candidate.source === 'local' && candidate.available
    );

    if (!plugin) {
      return null;
    }

    return {
      id: plugin.id,
      name: plugin.name,
      prompt: pluginChatPrompt({ id: plugin.id, name: plugin.name }),
    };
  }, [mentionCandidates]);
  const voice = useVoiceInput(setInput);
  const { cancel: cancelVoice } = voice;

  const {
    activeBuddy,
    buddyCardVisible,
    buddyChatMode,
    buddyNotice,
    buddyPanel,
    handleBuddyPanelSelect,
    setBuddyChatMode,
    buddyPetPulse,
    buddySoul,
    buddySoulPending,
    buddyThinking,
    handleBuddyCardNotice,
    handleBuddyCommand,
    handleGenerateBuddySoul,
    runBuddyAsk,
    setActiveBuddy,
    setBuddyCardVisible,
  } = useChatBuddy({
    user,
    db,
    cancelVoice,
    clearDraft,
    setAttachments,
    activeIdRef,
    adoptConversation,
    scopeAgentId,
    setMessages,
    store,
    refreshList,
    messages,
  });

  const refreshConversations = useCallback(async () => {
    await refreshList();
  }, [refreshList]);

  const {
    actionableTaskNotice,
    failure,
    isGenerating,
    isSending,
    liveToolEvents,
    regenerateMessage,
    reset: resetTurn,
    retryMessage,
    send,
    setFeedback,
    startFromSuggestion,
    stopCurrentAgent,
    streamedText,
    turnState,
  } = useChatSend({
    db,
    user,
    agent,
    scopeAgentId,
    channel,
    store,
    activeIdRef,
    adoptConversation,
    setMessages,
    refreshConversations,
    setAiReady,
    setAiLabel,
    selectedProject,
    allowCreatorMode,
    creatorMode,
    includeMainChannelIndex,
    channels,
    mentionCandidates,
    input,
    attachments,
    clearDraft,
    setAttachments,
    cancelVoice,
    activeBuddy,
    setActiveBuddy,
    buddyThinking,
    buddySoulPending,
    handleBuddyCommand,
    runBuddyAsk,
    messages,
    mergeMessages,
  });

  const { contextChip, latestSuggestions, rows } = useChatSuggestions({
    failure,
    input,
    isSending,
    messages,
    keyboardVisible: responsive.keyboardVisible,
    streamedText,
    replaceAssistantMessageId: turnState.payload?.replaceAssistantMessageId ?? null,
    channel,
    isTaskDetail,
    selectedProject,
  });

  const editMessage = useCallback(
    (message: ChatMessage) => {
      setInput(message.content);
      setAttachments([]);
    },
    [setAttachments, setInput]
  );

  const {
    atBottom,
    handleContentSizeChange,
    handleScroll,
    scrollRef,
    scrollToLatest,
    onScrollBeginDrag,
    scrollToMessage,
    showJumpToLatest,
  } = useChatScroll({
    keyboardVisible: responsive.keyboardVisible,
    reducedMotion,
    rows,
  });

  return {
    cancelVoice,
    clearDraft,
    input,
    mentionCandidates,
    mentionNotice,
    mentionResolution,
    pluginStarter,
    setInput,
    voice,
    activeBuddy,
    buddyChatMode,
    buddyPanel,
    handleBuddyPanelSelect,
    setBuddyChatMode,
    actionableTaskNotice,
    atBottom,
    buddyCardVisible,
    buddyNotice,
    buddyPetPulse,
    buddySoul,
    buddySoulPending,
    buddyThinking,
    contextChip,
    editMessage,
    failure,
    handleBuddyCardNotice,
    handleGenerateBuddySoul,
    handleBuddyCommand,
    handleContentSizeChange,
    handleScroll,
    onScrollBeginDrag,
    isGenerating,
    isSending,
    liveToolEvents,
    regenerateMessage,
    resetTurn,
    retryMessage,
    latestSuggestions,
    rows,
    runBuddyAsk,
    scrollRef,
    scrollToLatest,
    scrollToMessage,
    send,
    showJumpToLatest,
    setActiveBuddy,
    setBuddyCardVisible,
    setFeedback,
    startFromSuggestion,
    stopCurrentAgent,
    streamedText,
    turnState,
  };
}
