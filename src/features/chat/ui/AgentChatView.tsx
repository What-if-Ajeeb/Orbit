import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View, type ListRenderItemInfo } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddToChatSheet } from '@/features/chat/ui/AddToChatSheet';
import { makeStyles } from '@/features/chat/ui/AgentChatView.styles';
import type {
  AgentChatViewProps,
  ChatRow,
} from '@/features/chat/ui/AgentChatView.types';
import {
  ALREADY_NEW_CHAT_MESSAGE,
  CHANNEL_SINGLE_THREAD_MESSAGE,
  hybridStateLabel,
  taskStatusLabel,
} from '@/features/chat/ui/chatViewHelpers';
import { useChatBuddy } from '@/features/chat/ui/hooks/useChatBuddy';
import { useChatScroll } from '@/features/chat/ui/hooks/useChatScroll';
import { useChatSend } from '@/features/chat/ui/hooks/useChatSend';
import { useChatSuggestions } from '@/features/chat/ui/hooks/useChatSuggestions';
import { useChatTaskDetail } from '@/features/chat/ui/hooks/useChatTaskDetail';
import { useChatThreadLoad } from '@/features/chat/ui/hooks/useChatThreadLoad';
import { AgentChatHeader } from '@/features/chat/ui/thread/AgentChatHeader';
import { ChatComposerArea } from '@/features/chat/ui/thread/ChatComposerArea';
import { ChatList } from '@/features/chat/ui/thread/ChatList';
import { ChatOverlays } from '@/features/chat/ui/thread/ChatOverlays';
import { ChatListFooter } from '@/features/chat/ui/thread/ChatListFooter';
import { ChatListRow } from '@/features/chat/ui/thread/ChatListRow';
import { JumpToLatest } from '@/features/chat/ui/thread/JumpToLatest';
import {
  ChannelBindingChip,
  ChannelEditorSheet,
  useChannels,
} from '@/features/channels';
import { usePluginMentions } from '@/features/chat/hooks/usePluginMentions';
import { BuddyProfileCard , DockedBuddyCompanion } from '@/features/buddy';
import { ChatEmptyState } from '@/features/chat/ui/ChatEmptyState';
import { ContextChip } from '@/features/chat/ui/ContextChip';
import { composerBottomPadding } from '@/features/chat/ui/composerSpacing';
import { ChatHistoryPanel } from '@/features/chat/ui/ChatHistoryPanel';
import { ChatOptionsMenu } from '@/features/chat/ui/ChatOptionsMenu';
import { ChatRenameDialog } from '@/features/chat/ui/ChatRenameDialog';
import { Composer } from '@/features/chat/ui/Composer';
import { FormError } from '@/shared/ui/FormError';
import { SidebarButton , useBottomContentInset } from '@/features/navigation';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useAppTheme, useStyles } from '@/shared/theme/context';
import { useChatDraft } from '@/features/chat/hooks/useChatDraft';
import { useConversationState } from '@/features/chat/hooks/useConversationState';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { fitChannelName } from '@/engine/channels/index';


import {
  mergeAttachments,
  pickCamera,
  pickDocuments,
  pickImages,
  type PickedAttachment,
} from '@/engine/chat/chat-attachments';
import { getChatStore, type ChatMessage, type Conversation } from '@/engine/chat/chat';
import { setWebSearchPreference } from '@/engine/chat/chat-preferences';
import { permissionManager } from '@/engine/permissions/index';
import {
  formatPluginMentionNotice,
  removePluginMentionTokens,
  resolvePluginMentions,
} from '@/engine/plugins/mentions';
import {
  WORKSPACE_PROJECT_SCOPE,
  listChatProjectScopes,
  type ChatProjectScope,
} from '@/engine/chat/project-scopes';
import { useVoiceInput } from '@/platform/voice/voice-input';
import { spacing } from '@/shared/theme/theme';

export type {
  ChannelChatHeader,
  TaskDetailAction,
  TaskDetailHeaderInfo,
} from '@/features/chat/ui/AgentChatView.types';

export function AgentChatView({
  agent,
  agentId,
  allowCreatorMode = false,
  showAddMenu = false,
  detail = null,
  channel = null,
  includeMainChannelIndex = false,
  headerAccessory = null,
}: AgentChatViewProps) {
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

  const [mountedAt] = useState(() => Date.now());
  const reducedMotion = useReducedMotion();

  const [loading, setLoading] = useState(true);
  const {
    activeId,
    activeIdRef,
    conversations,
    messages,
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
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [aiLabel, setAiLabel] = useState('Local mode');
  const [error, setError] = useState<string | null>(null);
  const [creatorMode, setCreatorMode] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(true);
  const [selectedProject, setSelectedProject] = useState<ChatProjectScope | null>(null);
  const [projectScopes, setProjectScopes] = useState<ChatProjectScope[]>([WORKSPACE_PROJECT_SCOPE]);
  const { draft: input, setDraft: setInput, clearDraft } = useChatDraft(
    user?.id ?? 0,
    scopeAgentId,
    activeId
  );
  const mentionCandidates = usePluginMentions();
  const mentionResolution = useMemo(
    () => resolvePluginMentions(input, mentionCandidates),
    [input, mentionCandidates]
  );
  const mentionNotice = formatPluginMentionNotice(mentionResolution.unresolved);
  const voice = useVoiceInput(setInput);
  const { cancel: cancelVoice } = voice;
  const {
    activeBuddy,
    buddyCardVisible,
    buddyNotice,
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
  });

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
  });

  const { contextChip, rows } = useChatSuggestions({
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
    [setInput]
  );

  const {
    atBottom,
    handleContentSizeChange,
    handleScroll,
    scrollRef,
    scrollToLatest,
  } = useChatScroll({
    keyboardVisible: responsive.keyboardVisible,
    reducedMotion,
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
  }, [activityUserId, addSheetOpen, db, showAddMenu]);

  if (!user) {
    return null;
  }

  const activeUser = user;
  const canSend =
    (!isTaskDetail || activeId !== null) &&
    !isSending &&
    !buddyThinking &&
    !agentStopped &&
    (input.trim().length > 0 || attachments.length > 0);
  function openAddSheet() {
    Keyboard.dismiss();
    setAddSheetOpen(true);
  }

  function closeAddSheet() {
    setAddSheetOpen(false);
  }

  async function attachFromSheet(picker: () => Promise<PickedAttachment[]>) {
    closeAddSheet();
    await addPicked(picker);
  }

  async function toggleWebSearch(enabled: boolean) {
    setWebSearchEnabled(enabled);

    try {
      const saved = await setWebSearchPreference(db, activeUser.id, scopeAgentId, enabled);
      setWebSearchEnabled(saved.webSearch !== false);
      setError(null);
    } catch (preferenceError) {
      setWebSearchEnabled(!enabled);
      setError(
        preferenceError instanceof Error
          ? preferenceError.message
          : 'Could not update the Web Search preference.'
      );
    }
  }

  function openConnectors() {
    closeAddSheet();
    router.navigate('/connections');
  }

  async function addPicked(picker: () => Promise<PickedAttachment[]>) {
    try {
      const picked = await picker();

      if (picked.length > 0) {
        setAttachments((current) => mergeAttachments(current, picked));
        setError(null);
      }
    } catch (pickerError) {
      setError(
        pickerError instanceof Error ? pickerError.message : 'Could not attach that file.'
      );
    }
  }

  async function startNewChat() {
    if (isChannelChat) {
      setError(CHANNEL_SINGLE_THREAD_MESSAGE);
      return;
    }

    if (isSending) {
      return;
    }

    closeHistoryPanel();
    setError(null);
    resetTurn();

    const outcome = await startNewChatState();

    if (outcome.status === 'already-new') {
      setError(ALREADY_NEW_CHAT_MESSAGE);
    } else if (outcome.status === 'failed') {
      setError(outcome.message);
    }
  }

  async function selectConversation(item: Conversation) {
    if (isChannelChat) {
      setError(CHANNEL_SINGLE_THREAD_MESSAGE);
      return;
    }

    closeHistoryPanel();

    if (isSending || item.id === activeIdRef.current) {
      return;
    }

    setError(null);
    resetTurn();
    await openConversation(item.id);
  }

  async function removeConversation(item: Conversation) {
    if (isChannelChat || Boolean(item.channelId)) {
      setError('This channel keeps one conversation. Channel chats cannot be deleted.');
      return;
    }

    if (isSending) {
      return;
    }

    await removeStoredConversation(item);
  }

  function confirmDeleteConversation(conversation: Conversation) {
    Alert.alert(
      'Delete chat?',
      `“${conversation.title}” and all its messages will be permanently deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void removeConversation(conversation);
          },
        },
      ]
    );
  }

  return (
    <KeyboardAvoidingView
      testID="chat-keyboard-avoiding-padding"
      behavior="padding"
      style={styles.root}
    >
      <View style={styles.flex}>
        <AgentChatHeader
          agent={agent}
          aiLabel={aiLabel}
          aiReady={aiReady}
          activeTitle={activeTitle}
          channel={channel}
          channelBinding={channelBinding}
          channelBindingHref={channelBindingHref}
          creatorMode={creatorMode}
          detail={detail}
          headerAccessory={headerAccessory}
          isGenerating={isGenerating}
          isLandscape={isLandscape}
          isSending={isSending}
          isTablet={responsive.isTablet}
          onChatMenu={openChatMenu}
          onDetailMenu={() => setDetailMenuVisible(true)}
          onHistory={openHistory}
          onNewChat={() => void startNewChat()}
          onOpenSidebar={openSidebar}
          onSelectModel={() => router.navigate('/settings/models')}
          onToggleCreatorMode={setCreatorMode}
          startNewChat={startNewChat}
        />

        <View style={styles.listWrap}>
          <ChatList
            rows={rows}
            contextChip={contextChip}
            failure={failure}
            isGenerating={isGenerating}
            liveToolEvents={liveToolEvents}
            streamedText={streamedText}
            retryMessage={retryMessage}
            detailTask={detail?.task ?? null}
            editMessage={editMessage}
            isTaskDetail={isTaskDetail}
            mountedAt={mountedAt}
            reducedMotion={reducedMotion}
            regenerateMessage={regenerateMessage}
            setFeedback={setFeedback}
            startFromSuggestion={startFromSuggestion}
            agent={agent}
            channel={channel}
            loading={loading}
            loadingEmpty={
              <View style={styles.loading}>
                <ActivityIndicator color={colors.accent} />
                <AppText style={styles.loadingText}>Loading conversation…</AppText>
              </View>
            }
            scrollRef={scrollRef}
            atBottom={atBottom}
            onScroll={handleScroll}
            onContentSizeChange={handleContentSizeChange}
            scrollToLatest={scrollToLatest}
            listStyle={styles.flex}
            contentContainerStyle={[
              styles.messageContent,
              responsive.isTablet && styles.contentWide,
              isLandscape && styles.landscapeMessageContent,
            ]}
          />
        </View>
      </View>

      <ChatComposerArea
        agent={agent}
        actionableTaskNotice={actionableTaskNotice}
        activeUser={activeUser}
        addSheetOpen={addSheetOpen}
        agentStopped={agentStopped}
        attachments={attachments}
        buddyNotice={buddyNotice}
        canSend={canSend}
        conversationNotice={conversationNotice}
        error={error}
        input={input}
        isLandscape={isLandscape}
        isSending={isSending}
        isTablet={responsive.isTablet}
        mentionCandidates={mentionCandidates}
        mentionNotice={mentionNotice}
        mentions={mentionResolution.mentions}
        onAdd={openAddSheet}
        onCamera={() => void attachFromSheet(pickCamera)}
        onChangeText={setInput}
        onCloseAddSheet={closeAddSheet}
        onConnectors={openConnectors}
        onDictate={() => {
          closeAddSheet();
          void voice.start(input);
        }}
        onDismissNotice={() => {
          setError(null);
          setNotice(null);
        }}
        onFiles={() => void attachFromSheet(pickDocuments)}
        onOpenVoiceMode={() => {
          voice.cancel(true);
          router.push({
            pathname: '/voice',
            params: activeId !== null ? { c: String(activeId) } : {},
          });
        }}
        onPhotos={() => void attachFromSheet(pickImages)}
        onRemoveAttachment={(id) =>
          setAttachments((current) => current.filter((item) => item.id !== id))
        }
        onRemoveMention={(pluginId) =>
          setInput(removePluginMentionTokens(input, pluginId, mentionCandidates))
        }
        onSend={() => void send()}
        onStop={() => void stopCurrentAgent()}
        onToggleWebSearch={(enabled) => void toggleWebSearch(enabled)}
        paddingBottom={composerBottomPadding(responsive.keyboardVisible, bottomInset)}
        projectScopes={projectScopes}
        selectedProject={selectedProject}
        setSelectedProject={setSelectedProject}
        showAddMenu={showAddMenu}
        voice={voice}
        webSearchEnabled={webSearchEnabled}
      />

      <ChatOverlays
        activeBuddy={activeBuddy}
        activeConversation={activeConversation}
        activeId={activeId}
        activeTitle={activeTitle}
        allowCreatorMode={allowCreatorMode}
        buddyCardVisible={buddyCardVisible}
        buddyPetPulse={buddyPetPulse}
        buddySoul={buddySoul}
        buddySoulPending={buddySoulPending}
        canSaveAsChannel={canSaveAsChannel}
        chatMenuVisible={chatMenuVisible}
        closeChatMenu={closeChatMenu}
        closeHistoryPanel={closeHistoryPanel}
        confirmDeleteConversation={confirmDeleteConversation}
        conversations={conversations}
        creatorMode={creatorMode}
        detail={detail}
        detailMenuVisible={detailMenuVisible}
        handleBuddyCardNotice={handleBuddyCardNotice}
        handleGenerateBuddySoul={handleGenerateBuddySoul}
        historyOpen={historyOpen}
        isChannelChat={isChannelChat}
        isSending={isSending}
        lockedConversationId={lockedConversationId}
        openAgentTools={openAgentTools}
        openHistory={openHistory}
        openRenameDialog={openRenameDialog}
        openSaveAsChannel={openSaveAsChannel}
        renameVisible={renameVisible}
        saveChannelVisible={saveChannelVisible}
        saveConversationAsChannel={saveConversationAsChannel}
        saveRename={saveRename}
        selectConversation={selectConversation}
        setBuddyCardVisible={setBuddyCardVisible}
        setCreatorMode={setCreatorMode}
        setDetailMenuVisible={setDetailMenuVisible}
        setError={setError}
        setRenameVisible={setRenameVisible}
        setSaveChannelVisible={setSaveChannelVisible}
        startNewChat={startNewChat}
      />
    </KeyboardAvoidingView>
  );
}
