import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, View } from 'react-native';

import { pickCamera, pickDocuments, pickImages } from '@/engine/chat/chat-attachments';
import { BuddyChatSurface, DockedBuddyCompanion } from '@/features/buddy';
import { pluginApprovalService } from '@/engine/plugins/approvals';
import { removePluginMentionTokens } from '@/engine/plugins/mentions';
import { composerBottomPadding } from '@/features/chat/ui/composerSpacing';
import { friendlyStepLabel } from '@/features/chat/ui/friendly-step';
import { ChatComposerArea } from '@/features/chat/ui/thread/ChatComposerArea';
import { ChatDock } from '@/features/chat/ui/thread/ChatDock';
import { shouldShowApprovalBanner } from '@/features/chat/ui/thread/chatDockModel';
import { usePendingApprovals } from '@/features/chat/ui/hooks/usePendingApprovals';
import { useVoiceHint } from '@/features/chat/ui/hooks/useVoiceHint';
import { ChatHeader } from '@/features/chat/ui/thread/ChatHeader';
import { ChatList } from '@/features/chat/ui/thread/ChatList';
import { ChatLoadingSkeleton } from '@/features/chat/ui/thread/ChatLoadingSkeleton';
import { ChatModeBanners } from '@/features/chat/ui/thread/ChatModeBanners';
import { ChatOverlays } from '@/features/chat/ui/thread/ChatOverlays';
import { chatHeaderStatus } from '@/features/chat/ui/thread/chatHeaderFor';
import { ConversationSwitcherSheet } from '@/features/chat/ui/topbar/ConversationSwitcherSheet';
import { useChatActivity } from '@/features/chat/ui/hooks/useChatActivity';
import { useChatScreenActions } from '@/features/chat/ui/hooks/useChatScreenActions';
import { useChatHeaderControls } from '@/features/chat/ui/hooks/useChatHeaderControls';
import { useChatScreenDeps } from '@/features/chat/ui/hooks/useChatScreenDeps';
import { useChatScreenHooks } from '@/features/chat/ui/hooks/useChatScreenHooks';
import { useChatTaskHooks } from '@/features/chat/ui/hooks/useChatTaskHooks';
import { useScopeChatRedirect } from '@/features/chat/ui/hooks/useScopeChatRedirect';
import { useThrottledValue } from '@/shared/hooks/useThrottledValue';
import type { AgentChatViewProps } from '@/features/chat/ui/AgentChatView.types';

/** The bar's friendly step never changes faster than this. */
const FRIENDLY_STEP_MS = 1500;

export function ChatScreen(props: AgentChatViewProps) {
  const deps = useChatScreenDeps(props);
  const hooks = useChatScreenHooks(deps);
  const task = useChatTaskHooks({ deps, screen: hooks });
  const all = { ...hooks, ...task };

  if (!deps.user) {
    return null;
  }

  return <ChatScreenReady deps={deps} hooks={all} user={deps.user} />;
}

function formatStorage(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}

type ScreenDeps = ReturnType<typeof useChatScreenDeps>;
type ScreenHooks = ReturnType<typeof useChatScreenHooks> &
  ReturnType<typeof useChatTaskHooks>;
type SignedInUser = NonNullable<ScreenDeps['user']>;

function ChatScreenReady({
  deps,
  hooks,
  user,
}: {
  deps: ScreenDeps;
  hooks: ScreenHooks;
  user: SignedInUser;
}) {
  const actions = useChatScreenActions({
    activeId: deps.activeId,
    activeIdRef: deps.activeIdRef,
    activeUser: user,
    agent: deps.agent,
    agentStopped: hooks.agentStopped,
    attachments: deps.attachments,
    buddyThinking: hooks.buddyThinking,
    closeHistoryPanel: hooks.closeHistoryPanel,
    db: deps.db,
    input: hooks.input,
    isChannelChat: deps.isChannelChat,
    isSending: hooks.isSending,
    isTaskDetail: deps.isTaskDetail,
    openConversation: deps.openConversation,
    removeStoredConversation: deps.removeStoredConversation,
    resetTurn: hooks.resetTurn,
    router: deps.router,
    scopeAgentId: deps.scopeAgentId,
    send: hooks.send,
    setAddSheetOpen: deps.setAddSheetOpen,
    setAttachments: deps.setAttachments,
    setError: deps.setError,
    setWebSearchEnabled: deps.setWebSearchEnabled,
    startNewChatState: deps.startNewChatState,
  });
  const [usage, setUsage] = useState<{ conversationId: number | null; label: string }>({
    conversationId: null,
    label: '',
  });
  const storageLabel = usage.conversationId === deps.activeId ? usage.label : '';

  useEffect(() => {
    if (deps.activeId === null) return;

    let active = true;
    void deps.store
      .conversationUsage(user.id, deps.activeId)
      .then((next) => {
        if (active) {
          setUsage({
            conversationId: deps.activeId,
            label: `${next.messages} messages · ${formatStorage(next.bytes)}`,
          });
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [deps.activeId, deps.store, user.id]);

  useEffect(() => {
    pluginApprovalService.dismissStaleForConversation(deps.activeId);
  }, [deps.activeId]);

  useScopeChatRedirect({
    activeChannelId: deps.channel?.id ?? null,
    channels: deps.channels,
  });

  const { dismissVoiceHint, voiceHintVisible } = useVoiceHint();
  const pendingApprovals = usePendingApprovals(user.id, deps.activeId);
  const needsInputCount = shouldShowApprovalBanner({
    pendingInConversation: pendingApprovals.length,
    atBottom: hooks.atBottom,
  })
    ? pendingApprovals.length
    : 0;
  const dockHidden =
    deps.responsive.keyboardVisible || hooks.input.trim().length > 0;
  const { rows, scrollToMessage, turnState } = hooks;
  const lastScrolledUser = useRef<number | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const activity = useChatActivity({ activeConversationId: deps.activeId });
  const friendlyStep = useThrottledValue(
    friendlyStepLabel(hooks.liveToolEvents[hooks.liveToolEvents.length - 1]?.toolName),
    FRIENDLY_STEP_MS
  );
  const running = hooks.isGenerating || hooks.isSending;
  const headerStatus = chatHeaderStatus({
    failed: hooks.failure !== null,
    needsInput: pendingApprovals.length > 0,
    running,
  });
  const unreadElsewhere = deps.channels.some(
    (channel) =>
      channel.id !== deps.channel?.id && channel.unread && !channel.muted
  );
  const bindingHref = hooks.channelBindingHref;
  const openSwitcher = useCallback(() => setSwitcherOpen(true), []);
  const closeSwitcher = useCallback(() => setSwitcherOpen(false), []);
  const openModelSettings = useCallback(
    () => deps.router.navigate('/settings/models'),
    [deps.router]
  );
  const { onLeftPress, onMore, onPress, onSelectConversation } = useChatHeaderControls({
    detail: deps.detail,
    openChatMenu: hooks.openChatMenu,
    openSidebar: deps.openSidebar,
    openSwitcher,
    router: deps.router,
    selectConversation: actions.selectConversation,
    setDetailMenuVisible: hooks.setDetailMenuVisible,
  });

  useEffect(() => {
    const id = turnState.payload?.userMessageId;

    if (!id || id === lastScrolledUser.current) {
      return;
    }

    if (!rows.some((row) => row.message.id === id)) {
      return;
    }

    lastScrolledUser.current = id;
    scrollToMessage(id);
  }, [rows, scrollToMessage, turnState.payload?.userMessageId]);

  return (
    <KeyboardAvoidingView
      testID="chat-keyboard-avoiding-padding"
      behavior="padding"
      style={deps.styles.root}
    >
      <View style={deps.styles.flex}>
        <ChatHeader
          activeTitle={hooks.activeTitle}
          activity={activity}
          agentName={deps.agent.name}
          aiLabel={deps.aiLabel}
          bindingName={hooks.channelBinding?.name ?? null}
          channel={deps.channel}
          detail={deps.detail}
          friendlyStep={friendlyStep}
          leftLabel={deps.detail ? 'Back to tasks' : undefined}
          moreLabel={deps.detail ? 'Task options' : undefined}
          pillAccessibilityLabel={
            deps.detail ? `Task options: ${deps.detail.title}` : undefined
          }
          onLeftPress={onLeftPress}
          onPress={onPress}
          onMore={onMore}
          status={headerStatus}
          unreadElsewhere={unreadElsewhere}
        />
        <ChatModeBanners
          aiReady={deps.aiReady}
          creatorMode={deps.creatorMode}
          onDisableCreatorMode={() => deps.setCreatorMode(false)}
        />

        <View style={deps.styles.listWrap}>
          <ChatList
            conversationId={deps.activeId}
            onLoadOlderMessages={deps.loadOlderMessages}
            rows={hooks.rows}
            contextChip={hooks.contextChip}
            failure={hooks.failure}
            isGenerating={hooks.isGenerating}
            liveToolEvents={hooks.liveToolEvents}
            streamedText={hooks.streamedText}
            retryMessage={hooks.retryMessage}
            detailTask={deps.detail?.task ?? null}
            editMessage={hooks.editMessage}
            isTaskDetail={deps.isTaskDetail}
            mountedAt={deps.mountedAt}
            reducedMotion={deps.reducedMotion}
            regenerateMessage={hooks.regenerateMessage}
            setFeedback={hooks.setFeedback}
            startFromSuggestion={hooks.startFromSuggestion}
            pluginStarter={hooks.pluginStarter}
            agent={deps.agent}
            channel={deps.channel}
            loading={deps.loading}
            loadingEmpty={<ChatLoadingSkeleton />}
            scrollRef={hooks.scrollRef}
            showJumpToLatest={hooks.showJumpToLatest}
            onScrollBeginDrag={hooks.onScrollBeginDrag}
            onScroll={hooks.handleScroll}
            onContentSizeChange={hooks.handleContentSizeChange}
            scrollToLatest={hooks.scrollToLatest}
            listStyle={deps.styles.flex}
            contentContainerStyle={[
              deps.styles.messageContent,
              deps.responsive.isTablet && deps.styles.contentWide,
              deps.isLandscape && deps.styles.landscapeMessageContent,
            ]}
          />
          <View
            pointerEvents="box-none"
            style={deps.styles.buddyOverlay}
            testID="buddy-reaction-overlay"
          >
            <DockedBuddyCompanion />
          </View>
        </View>
      </View>

      <ChatDock
        needsInputCount={needsInputCount}
        onReview={hooks.scrollToLatest}
        suggestions={hooks.latestSuggestions}
        onSuggestion={hooks.startFromSuggestion}
        voiceHintVisible={voiceHintVisible}
        onDismissVoiceHint={dismissVoiceHint}
        hidden={dockHidden}
      />

      <BuddyChatSurface
        buddy={hooks.activeBuddy}
        mode={hooks.buddyChatMode}
        onBuddyChanged={hooks.setActiveBuddy}
        onCommand={hooks.handleBuddyCommand}
        onGenerateSoul={hooks.handleGenerateBuddySoul}
        onModeChange={hooks.setBuddyChatMode}
        onNotice={hooks.handleBuddyCardNotice}
        onSelectPanel={hooks.handleBuddyPanelSelect}
        panel={hooks.buddyPanel}
        petPulse={hooks.buddyPetPulse}
        soul={
          hooks.activeBuddy && hooks.buddySoul?.buddyId === hooks.activeBuddy.id
            ? hooks.buddySoul
            : null
        }
        soulPending={hooks.buddySoulPending}
      />

      <ChatComposerArea
        agent={deps.agent}
        actionableTaskNotice={hooks.actionableTaskNotice}
        activeUser={user}
        addSheetOpen={deps.addSheetOpen}
        agentStopped={hooks.agentStopped}
        attachments={deps.attachments}
        buddyNotice={hooks.buddyNotice}
        canSend={actions.canSend}
        conversationNotice={deps.conversationNotice}
        error={deps.error}
        input={hooks.input}
        isLandscape={deps.isLandscape}
        isSending={hooks.isSending}
        isTablet={deps.responsive.isTablet}
        mentionCandidates={hooks.mentionCandidates}
        mentionNotice={hooks.mentionNotice}
        mentions={hooks.mentionResolution.mentions}
        onAdd={actions.openAddSheet}
        onCamera={() => void actions.attachFromSheet(pickCamera)}
        onChangeText={hooks.setInput}
        onCloseAddSheet={actions.closeAddSheet}
        onConnectors={actions.openConnectors}
        onDictate={() => {
          actions.closeAddSheet();
          void hooks.voice.start(hooks.input);
        }}
        onDismissNotice={() => {
          deps.setError(null);
          deps.setNotice(null);
        }}
        onFiles={() => void actions.attachFromSheet(pickDocuments)}
        onOpenVoiceMode={() => {
          hooks.voice.cancel(true);
          deps.router.push({
            pathname: '/voice',
            params: {
              ...(deps.activeId !== null ? { c: String(deps.activeId) } : {}),
              agentId: deps.agent.id,
              ...(deps.channel ? { channelId: deps.channel.id } : {}),
            },
          });
        }}
        onPhotos={() => void actions.attachFromSheet(pickImages)}
        onRemoveAttachment={(id) =>
          deps.setAttachments((current) => current.filter((item) => item.id !== id))
        }
        onRemoveMention={(pluginId) =>
          hooks.setInput(
            removePluginMentionTokens(hooks.input, pluginId, hooks.mentionCandidates)
          )
        }
        onSend={() => void hooks.send()}
        onStop={() => void hooks.stopCurrentAgent()}
        onToggleWebSearch={(enabled) => void actions.toggleWebSearch(enabled)}
        paddingBottom={composerBottomPadding(
          deps.responsive.keyboardVisible,
          deps.bottomInset
        )}
        projectScopes={deps.projectScopes}
        selectedProject={deps.selectedProject}
        setSelectedProject={deps.setSelectedProject}
        showAddMenu={deps.showAddMenu}
        voice={hooks.voice}
        webSearchEnabled={deps.webSearchEnabled}
      />

      <ChatOverlays
        activeBuddy={hooks.activeBuddy}
        activeConversation={deps.activeConversation}
        activeId={deps.activeId}
        activeTitle={hooks.activeTitle}
        allowCreatorMode={deps.allowCreatorMode}
        buddyCardVisible={hooks.buddyCardVisible}
        buddyPetPulse={hooks.buddyPetPulse}
        buddySoul={hooks.buddySoul}
        buddySoulPending={hooks.buddySoulPending}
        canSaveAsChannel={hooks.canSaveAsChannel}
        chatMenuVisible={hooks.chatMenuVisible}
        closeChatMenu={hooks.closeChatMenu}
        closeHistoryPanel={hooks.closeHistoryPanel}
        confirmDeleteConversation={actions.confirmDeleteConversation}
        conversations={deps.conversations}
        creatorMode={deps.creatorMode}
        detail={deps.detail}
        detailMenuVisible={hooks.detailMenuVisible}
        handleBuddyCardNotice={hooks.handleBuddyCardNotice}
        handleGenerateBuddySoul={hooks.handleGenerateBuddySoul}
        historyOpen={hooks.historyOpen}
        isChannelChat={deps.isChannelChat}
        isSending={hooks.isSending}
        lockedConversationId={deps.lockedConversationId}
        openAgentTools={hooks.openAgentTools}
        openHistory={hooks.openHistory}
        openRenameDialog={hooks.openRenameDialog}
        openSaveAsChannel={hooks.openSaveAsChannel}
        renameVisible={hooks.renameVisible}
        saveChannelVisible={hooks.saveChannelVisible}
        saveConversationAsChannel={deps.saveConversationAsChannel}
        saveRename={hooks.saveRename}
        storageLabel={storageLabel}
        selectConversation={actions.selectConversation}
        setBuddyCardVisible={hooks.setBuddyCardVisible}
        setCreatorMode={deps.setCreatorMode}
        setDetailMenuVisible={hooks.setDetailMenuVisible}
        setError={deps.setError}
        setRenameVisible={hooks.setRenameVisible}
        setSaveChannelVisible={hooks.setSaveChannelVisible}
        startNewChat={actions.startNewChat}
        bindingLabel={hooks.channelBinding?.name ?? null}
        onOpenBinding={bindingHref ? () => deps.router.push(bindingHref) : undefined}
      />

      {deps.detail ? null : (
        <ConversationSwitcherSheet
          visible={switcherOpen}
          onClose={closeSwitcher}
          conversations={deps.conversations}
          activeId={deps.activeId}
          agentName={deps.agent.name}
          modelName={deps.aiLabel}
          channelActivity={activity.perChannel}
          historyEnabled={!deps.isChannelChat}
          onSelectModel={openModelSettings}
          onSelectConversation={onSelectConversation}
        />
      )}
    </KeyboardAvoidingView>
  );
}
