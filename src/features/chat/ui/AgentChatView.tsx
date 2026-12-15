import Ionicons from '@expo/vector-icons/Ionicons';
import * as Crypto from 'expo-crypto';
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ActivityIndicator, Alert, Animated, AppState, FlatList, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View, type ListRenderItemInfo, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddToChatSheet } from '@/features/chat/ui/AddToChatSheet';
import { makeStyles } from '@/features/chat/ui/AgentChatView.styles';
import type {
  AgentChatViewProps,
  BuddySoulState,
  ChatListRowProps,
  ChatRow,
} from '@/features/chat/ui/AgentChatView.types';
import {
  ALREADY_NEW_CHAT_MESSAGE,
  CHANNEL_SINGLE_THREAD_MESSAGE,
  buddyAddressNames,
  buddyDisplayName,
  describeAiMode,
  hybridStateLabel,
  isNearBottom,
  lastIndexWhere,
  taskStatusLabel,
  toPickedAttachment,
} from '@/features/chat/ui/chatViewHelpers';
import { makeChatRowStyles } from '@/features/chat/ui/thread/chatRowStyles';
import { makeJumpToLatestStyles } from '@/features/chat/ui/thread/jumpToLatestStyles';
import {
  ChannelBindingChip,
  ChannelEditorSheet,
  channelBindingFor,
  pluginIcon,
  useChannels,
} from '@/features/channels';
import { usePluginMentions } from '@/features/chat/hooks/usePluginMentions';
import { BuddyProfileCard , DockedBuddyCompanion , useBuddyReactions } from '@/features/buddy';
import { BuddyReplyHeader } from '@/features/chat/ui/BuddyReplyHeader';
import { ChatBubble } from '@/features/chat/ui/ChatBubble';
import { ChatEmptyState } from '@/features/chat/ui/ChatEmptyState';
import { ContextChip, type ContextChipData } from '@/features/chat/ui/ContextChip';
import { composerBottomPadding, shouldShowFollowUps } from '@/features/chat/ui/composerSpacing';
import { MessageTimeSeparator } from '@/features/chat/ui/MessageTimeSeparator';
import { buildThreadMeta, type ThreadMeta } from '@/features/chat/ui/threadRunMeta';
import { ChatHistoryPanel } from '@/features/chat/ui/ChatHistoryPanel';
import { ChatOptionsMenu } from '@/features/chat/ui/ChatOptionsMenu';
import { ChatRenameDialog } from '@/features/chat/ui/ChatRenameDialog';
import { Composer } from '@/features/chat/ui/Composer';
import { FollowUpSuggestions } from '@/features/chat/ui/FollowUpSuggestions';
import { FormError } from '@/shared/ui/FormError';
import { MessageActions } from '@/features/chat/ui/MessageActions';
import { ThinkingIndicator } from '@/features/chat/ui/ThinkingIndicator';
import { friendlyStepLabel } from '@/features/chat/ui/friendly-step';
import { SidebarButton , useBottomContentInset } from '@/features/navigation';
import { TurnFailure } from '@/features/chat/ui/TurnFailure';
import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';
import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useAppTheme, useStyles } from '@/shared/theme/context';
import { announce } from '@/platform/observability/announcements';
import { useChatDraft } from '@/features/chat/hooks/useChatDraft';
import { useChatTurn } from '@/features/chat/hooks/useChatTurn';
import { useConversationState } from '@/features/chat/hooks/useConversationState';
import { useEntrance, usePressScale } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { fitChannelName } from '@/engine/channels/index';

import { requestBuddyCompletion } from '@/engine/ai/buddy-chat';
import { isAiConfigured, loadAiSettings } from '@/engine/ai/settings';
import { detectBuddyAsk, type BuddyAsk } from '@/engine/buddy/ask-detector';
import { BUDDY_COMMAND_LIST, parseBuddyCommand, type BuddyCommand } from '@/engine/buddy/commands';
import { loadBuddyChatContextEnabled } from '@/engine/buddy/chat-settings';
import { requestBuddySoul } from '@/engine/buddy/soul';
import { getActiveBuddy } from '@/engine/buddy/store';
import {
  mergeAttachments,
  pickCamera,
  pickDocuments,
  pickImages,
  type PickedAttachment,
} from '@/engine/chat/chat-attachments';
import { getChatStore, type ChatMessage, type Conversation } from '@/engine/chat/chat';
import { setWebSearchPreference } from '@/engine/chat/chat-preferences';
import { suggestFollowUps } from '@/engine/chat/chat-followups';
import { isTaskNoticeActionable, type ChatTurnPayload } from '@/engine/chat/chat-turn';
import { permissionManager } from '@/engine/permissions/index';
import {
  formatPluginMentionNotice,
  removePluginMentionTokens,
  resolvePluginMentions,
} from '@/engine/plugins/mentions';
import {
  WORKSPACE_PROJECT_ID,
  WORKSPACE_PROJECT_LABEL,
  WORKSPACE_PROJECT_SCOPE,
  listChatProjectScopes,
  type ChatProjectScope,
} from '@/engine/chat/project-scopes';
import { useVoiceInput } from '@/platform/voice/voice-input';
import { WELCOME_POLICY, ensureWelcomeMessage } from '../state/welcome';
import { spacing } from '@/shared/theme/theme';

export type {
  ChannelChatHeader,
  TaskDetailAction,
  TaskDetailHeaderInfo,
} from '@/features/chat/ui/AgentChatView.types';

const ChatListRow = memo(function ChatListRow({
  item,
  structured,
  task,
  animateIn = false,
  onRetry,
  onEdit,
  onRegenerate,
  onFeedback,
  onSuggestion,
}: ChatListRowProps) {
  const styles = useStyles(makeChatRowStyles);
  const [animateOnMount] = useState(animateIn);
  const entrance = useEntrance({ enabled: animateOnMount, offsetY: 6, duration: 180 });
  const showFollowUps =
    !structured &&
    !item.streaming &&
    item.message.role === 'assistant' &&
    item.suggestions.length > 0 &&
    (item.message.kind === 'welcome' || item.showActions);

  const tight = item.runPosition === 'middle' || item.runPosition === 'last';

  return (
    <Animated.View style={[styles.row, tight && styles.rowTight, entrance]}>
      {item.showTimeSeparator ? (
        <MessageTimeSeparator createdAt={item.message.createdAt} />
      ) : null}
      {item.message.buddy ? <BuddyReplyHeader buddy={item.message.buddy} /> : null}
      <ChatBubble
        message={item.message}
        runPosition={item.runPosition}
        streaming={item.streaming}
        structured={structured}
        task={task}
      />
      {item.failure ? <TurnFailure failure={item.failure} onRetry={onRetry} /> : null}
      {item.showActions && !item.streaming ? (
        <MessageActions
          compact={item.message.role === 'assistant'}
          message={item.message}
          onEdit={item.message.role === 'user' ? () => onEdit(item.message) : undefined}
          onRegenerate={item.message.role === 'assistant' ? onRegenerate : undefined}
          onFeedback={
            item.message.role === 'assistant'
              ? (feedback) => onFeedback(item.message, feedback)
              : undefined
          }
        />
      ) : null}
      {showFollowUps ? (
        <FollowUpSuggestions suggestions={item.suggestions} onSuggestion={onSuggestion} />
      ) : null}
    </Animated.View>
  );
}, (previous, next) => {
  return (
    previous.item.message === next.item.message &&
    previous.item.failure === next.item.failure &&
    previous.item.showActions === next.item.showActions &&
    previous.item.streaming === next.item.streaming &&
    previous.item.runPosition === next.item.runPosition &&
    previous.item.showTimeSeparator === next.item.showTimeSeparator &&
    previous.item.suggestions === next.item.suggestions &&
    previous.animateIn === next.animateIn &&
    previous.structured === next.structured &&
    previous.task === next.task &&
    previous.onRetry === next.onRetry &&
    previous.onEdit === next.onEdit &&
    previous.onRegenerate === next.onRegenerate &&
    previous.onFeedback === next.onFeedback &&
    previous.onSuggestion === next.onSuggestion
  );
});

function JumpToLatest({ onPress }: { onPress: () => void }) {
  const styles = useStyles(makeJumpToLatestStyles);
  const entrance = useEntrance({ offsetY: 4, duration: 140 });
  const press = usePressScale(0.96);

  return (
    <Animated.View style={[styles.jumpButton, entrance]}>
      <Animated.View style={press.animatedStyle}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Jump to latest"
          onPress={onPress}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          style={styles.jumpInner}
        >
          <AppText style={styles.jumpText}>Jump to latest ↓</AppText>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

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
  const lockedConversationId = detail?.conversationId ?? channel?.conversationId ?? null;
  const isTaskDetail = detail !== null;
  const {
    prompt,
    t: promptStamp,
    c: conversationParam,
    n: newParam,
    h: historyParam,
  } = useLocalSearchParams<{ prompt?: string; t?: string; c?: string; n?: string; h?: string }>();

  const scrollRef = useRef<FlatList<ChatRow>>(null);
  const handledPromptRef = useRef<string | null>(null);
  const handledNavRef = useRef<string | null>(null);
  const [mountedAt] = useState(() => Date.now());
  const atBottomRef = useRef(true);
  const announcedTurnRef = useRef<string | null>(null);
  const buddyAskRef = useRef(false);
  const scrollFrameRef = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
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
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [aiLabel, setAiLabel] = useState('Local mode');
  const [agentStopped, setAgentStopped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creatorMode, setCreatorMode] = useState(false);
  const [historyManualOpen, setHistoryManualOpen] = useState(false);
  const [historyDismissedKey, setHistoryDismissedKey] = useState<string | null>(null);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [webSearchEnabled, setWebSearchEnabled] = useState(true);
  const [selectedProject, setSelectedProject] = useState<ChatProjectScope | null>(null);
  const [projectScopes, setProjectScopes] = useState<ChatProjectScope[]>([WORKSPACE_PROJECT_SCOPE]);
  const [detailMenuVisible, setDetailMenuVisible] = useState(false);
  const [chatMenuVisible, setChatMenuVisible] = useState(false);
  const [renameVisible, setRenameVisible] = useState(false);
  const [saveChannelVisible, setSaveChannelVisible] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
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
    events: buddyEvents,
    mode: buddyReactionMode,
    setReactionMode: setBuddyReactionMode,
  } = useBuddyReactions();
  const [buddyThinking, setBuddyThinking] = useState(false);
  const [activeBuddy, setActiveBuddy] = useState<
    Awaited<ReturnType<typeof getActiveBuddy>>
  >(null);
  const [buddyCardVisible, setBuddyCardVisible] = useState(false);
  const [buddyNotice, setBuddyNotice] = useState<string | null>(null);
  const [buddyPetPulse, setBuddyPetPulse] = useState(0);
  const [buddySoul, setBuddySoul] = useState<BuddySoulState | null>(null);
  const [buddySoulPending, setBuddySoulPending] = useState(false);
  const previousReactionModeRef = useRef<'minimal' | 'full'>('full');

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

  const turn = useChatTurn({
    db,
    user,
    agent,
    scopeAgentId,
    channelId: channel?.id ?? null,
    store,
    activeIdRef,
    onConversationCreated: adoptConversation,
    onMessagesChanged: setMessages,
    onConversationsRefreshed: refreshConversations,
    onSettingsLoaded: (configured, label) => {
      setAiReady(configured);
      setAiLabel(label);
    },
    getTurnContext: (text) => ({
      projectId: selectedProject?.id ?? WORKSPACE_PROJECT_ID,
      projectLabel: selectedProject?.label ?? WORKSPACE_PROJECT_LABEL,
      creatorMode: allowCreatorMode && creatorMode,
      channelPurpose: channel?.purpose ?? null,
mainChannelIndex:
        includeMainChannelIndex && !channel ? (channels ?? []) : null,
      channelPluginId: channel?.pluginId ?? null,
      onlyBoundPluginTools: channel?.onlyBoundPluginTools === true,
      mentionedPlugins: resolvePluginMentions(text, mentionCandidates).mentions.map(
        (plugin) => ({ id: plugin.id, name: plugin.name })
      ),
    }),
  });
  const {
    state: turnState,
    isActive: isSending,
    run: runTurn,
    retry: retryTurn,
    regenerate: regenerateTurn,
  } = turn;
  const { streamedText, toolEvents: liveToolEvents, failure, taskNotice } = turnState;
  const isGenerating = turnState.status === 'sending' || turnState.status === 'streaming';
  const actionableTaskNotice = isTaskNoticeActionable(taskNotice) ? taskNotice : null;

  const generateBuddySoul = useCallback(
    async (buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>) => {
      setBuddySoulPending(true);
      try {
        const soul = await requestBuddySoul(buddy);
        setBuddySoul({ buddyId: buddy.id, ...soul });
        return soul;
      } finally {
        setBuddySoulPending(false);
      }
    },
    []
  );

  const handleGenerateBuddySoul = useCallback(() => {
    const buddy = activeBuddy;
    if (!buddy || buddySoulPending) return;
    void generateBuddySoul(buddy).then((soul) => {
      const notice =
        soul.source === 'ai'
          ? `${buddyDisplayName(buddy)} has a new AI soul.`
          : `${buddyDisplayName(buddy)} kept its local quirk. AI is unavailable.`;
      setBuddyNotice(notice);
      announce(notice);
    });
  }, [activeBuddy, buddySoulPending, generateBuddySoul]);

  const handleBuddyCardNotice = useCallback((notice: string) => {
    setBuddyNotice(notice);
    announce(notice);
  }, []);

  const handleBuddyCommand = useCallback(
    async (command: BuddyCommand) => {
      cancelVoice();
      clearDraft();
      setAttachments([]);

      let notice: string | null = null;

      try {
        switch (command.kind) {
          case 'open':
          case 'card':
          case 'pet': {
            const buddy = activeBuddy ?? (user ? await getActiveBuddy(db, user.id) : null);
            if (!buddy) {
              notice = 'No Buddy is active yet.';
              break;
            }
            setActiveBuddy(buddy);
            setBuddyCardVisible(true);
            if (command.kind === 'pet') {
              setBuddyPetPulse((current) => current + 1);
              notice = `${buddyDisplayName(buddy)} loved that. Hearts are local only.`;
            } else {
              notice = `${buddyDisplayName(buddy)} profile opened.`;
            }
            break;
          }
          case 'off':
          case 'mute': {
            if (buddyReactionMode !== 'off') {
              previousReactionModeRef.current = buddyReactionMode;
            }
            await setBuddyReactionMode('off');
            notice =
              command.kind === 'mute'
                ? 'Buddy is muted. Reactions use no AI.'
                : 'Buddy reactions are off. Reactions use no AI.';
            break;
          }
          case 'on':
          case 'unmute': {
            const next =
              buddyReactionMode === 'off'
                ? previousReactionModeRef.current
                : buddyReactionMode;
            await setBuddyReactionMode(next);
            notice =
              command.kind === 'unmute'
                ? 'Buddy is unmuted. Reactions are on.'
                : 'Buddy reactions are on.';
            break;
          }
          case 'soul': {
            const buddy = activeBuddy ?? (user ? await getActiveBuddy(db, user.id) : null);
            if (!buddy) {
              notice = 'No Buddy is active yet.';
              break;
            }
            setActiveBuddy(buddy);
            setBuddyCardVisible(true);
            const soul = await generateBuddySoul(buddy);
            notice =
              soul.source === 'ai'
                ? `${buddyDisplayName(buddy)} has a new AI soul.`
                : `${buddyDisplayName(buddy)} kept its local quirk. AI is unavailable.`;
            break;
          }
          case 'unsupported': {
            notice = `Buddy commands: ${BUDDY_COMMAND_LIST.join(', ')}.`;
            break;
          }
        }
      } catch {
        notice = 'Could not update Buddy. Please try again.';
      }

      setBuddyNotice(notice);
      if (notice) announce(notice);
    },
    [
      activeBuddy,
      buddyReactionMode,
      cancelVoice,
      clearDraft,
      db,
      generateBuddySoul,
      setBuddyReactionMode,
      user,
    ]
  );

  const runBuddyAsk = useCallback(
    async (
      buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>,
      prompt: string,
      originalText: string
    ) => {
      if (!user || buddyAskRef.current) return;
      buddyAskRef.current = true;
      setBuddyThinking(true);

      try {
        const turnKey = Crypto.randomUUID();
        let conversationId = activeIdRef.current;
        if (conversationId == null) {
          const created = await store.createConversation(user.id, 'New chat', scopeAgentId);
          adoptConversation(created);
          conversationId = created.id;
        }

        await store.addMessage(
          user.id,
          conversationId,
          'user',
          originalText,
          [],
          [],
          {
            agentId: scopeAgentId,
            turnKey,
            buddy: { source: 'user', asked: true, speciesId: buddy.speciesId, formId: buddy.currentFormId },
          }
        );

        const includeChatContext = await loadBuddyChatContextEnabled();
        let lastAssistantReply: string | null = null;
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          const candidate = messages[index];
          if (candidate?.role === 'assistant' && !candidate.buddy) {
            lastAssistantReply = candidate.content;
            break;
          }
        }

        const reply = await requestBuddyCompletion({
          buddy,
          message: prompt || originalText,
          contextEvents: buddyEvents,
          lastAssistantReply,
          includeChatContext,
        });

        await store.addMessage(
          user.id,
          conversationId,
          'assistant',
          reply.text,
          [],
          [],
          {
            agentId: scopeAgentId,
            turnKey,
            buddy: {
              source: reply.source,
              offline: reply.offline,
              speciesId: buddy.speciesId,
              formId: buddy.currentFormId,
            },
          }
        );

        const refreshed = await store.listMessages(user.id, conversationId, 200);
        setMessages(refreshed);
        await refreshConversations();

        announce(`${buddyDisplayName(buddy)} replied: ${reply.text}`);
      } catch {
        // A Buddy exchange never blocks or changes the agent. Failures are local.
      } finally {
        buddyAskRef.current = false;
        setBuddyThinking(false);
      }
    },
    [
      activeIdRef,
      adoptConversation,
      buddyEvents,
      messages,
      refreshConversations,
      scopeAgentId,
      setMessages,
      store,
      user,
    ]
  );

  const rows = useMemo<ChatRow[]>(() => {
    // While regenerating, the reply being replaced is hidden so the streaming
    // row is the only assistant answer on screen.
    const replacingAssistantId = isSending
      ? (turnState.payload?.replaceAssistantMessageId ?? null)
      : null;
    const seenIds = new Set<number>();
    const visibleMessages = messages.filter((message) => {
      if (message.id === replacingAssistantId || seenIds.has(message.id)) {
        return false;
      }

      seenIds.add(message.id);
      return true;
    });

    const lastUserIndex = lastIndexWhere(
      visibleMessages,
      (message) => message.role === 'user' && !message.buddy
    );
    const lastAssistantIndex = lastIndexWhere(
      visibleMessages,
      (message) =>
        message.role === 'assistant' &&
        !message.buddy &&
        message.kind !== 'plugin_post'
    );
    const recentUserPrompts = visibleMessages
      .filter((message) => message.role === 'user' && !message.buddy)
      .slice(-4)
      .map((message) => message.content);
    const followUps =
      lastAssistantIndex >= 0 && !isSending
        ? suggestFollowUps(visibleMessages[lastAssistantIndex], recentUserPrompts)
        : [];
    const lastAssistantMessage =
      lastAssistantIndex >= 0 ? visibleMessages[lastAssistantIndex] : null;
    const statusFollowUps = lastAssistantMessage?.statusOverview?.channels.length
      ? ['Summarize my status with AI', ...followUps]
      : followUps;
    const followUpsAllowed = shouldShowFollowUps(responsive.keyboardVisible, input);

    const result: Omit<ChatRow, keyof ThreadMeta>[] = visibleMessages.map((message, index) => {
      const welcome = message.kind === 'welcome' ? message.welcome : undefined;

      return {
        message,
        failure: failure?.userMessageId === message.id ? failure : null,
        showActions:
          !welcome &&
          message.kind !== 'plugin_post' &&
          !isSending &&
          !message.buddy &&
          (index === lastUserIndex || index === lastAssistantIndex),
        streaming: false,
        suggestions:
          welcome && followUpsAllowed
            ? welcome.starters
            : index === lastAssistantIndex && followUpsAllowed
              ? statusFollowUps
              : [],
      };
    });

    if (isSending && streamedText.trim()) {
      result.push({
        message: {
          id: -1,
          role: 'assistant',
          content: streamedText,
          traces: [],
          artifacts: [],
          createdAt: 0,
        },
        failure: null,
        showActions: false,
        streaming: true,
        suggestions: [],
      });
    }

    const meta = buildThreadMeta(result.map((row) => row.message));

    return result.map((row, index) => ({ ...row, ...meta[index] }));
  }, [failure, input, isSending, messages, responsive.keyboardVisible, streamedText, turnState.payload?.replaceAssistantMessageId]);

  const contextChip = useMemo<ContextChipData | null>(() => {
    if (isTaskDetail) return null;
    if (channel) return { icon: 'chatbubbles-outline', label: channel.name };
    return selectedProject && selectedProject.id !== WORKSPACE_PROJECT_ID
      ? { icon: 'folder-outline', label: selectedProject.label }
      : null;
  }, [channel, isTaskDetail, selectedProject]);

  const send = useCallback(
    async (rawText?: string) => {
      if (isSending || buddyThinking || buddySoulPending) {
        return;
      }

      const text = (rawText ?? input).trim();

      if (!text && attachments.length === 0) {
        return;
      }

      const command = parseBuddyCommand(text);
      if (command && attachments.length === 0) {
        await handleBuddyCommand(command);
        return;
      }

      cancelVoice();
      const payload: ChatTurnPayload = { text, attachments: [...attachments] };
      clearDraft();
      setAttachments([]);

      if (text && attachments.length === 0 && user) {
        let ask: BuddyAsk = { matched: false, pattern: null, prompt: '' };
        try {
          const buddy = activeBuddy ?? (await getActiveBuddy(db, user.id));
          if (buddy) {
            setActiveBuddy(buddy);
            ask = detectBuddyAsk(text, buddyAddressNames(buddy));
          }
          if (ask.matched && buddy) {
            await runBuddyAsk(buddy, ask.prompt, text);
            return;
          }
        } catch {
          // A failed Buddy lookup must never prevent the agent from answering.
        }
      }

      await runTurn(payload, true);
    },
    [
      activeBuddy,
      attachments,
      buddySoulPending,
      buddyThinking,
      cancelVoice,
      clearDraft,
      db,
      handleBuddyCommand,
      input,
      isSending,
      runBuddyAsk,
      runTurn,
      user,
    ]
  );

  const startFromSuggestion = useCallback(
    (prompt: string) => {
      void send(prompt);
    },
    [send]
  );

  const editMessage = useCallback(
    (message: ChatMessage) => {
      setInput(message.content);
      setAttachments([]);
    },
    [setInput]
  );

  const regenerateMessage = useCallback(() => {
    const assistantIndex = lastIndexWhere(messages, (message) => message.role === 'assistant');

    if (assistantIndex < 0) {
      return;
    }

    const userIndex = lastIndexWhere(
      messages.slice(0, assistantIndex),
      (message) => message.role === 'user'
    );

    if (userIndex < 0) {
      return;
    }

    const userMessage = messages[userIndex];

    void regenerateTurn({
      text: userMessage.content,
      attachments: (userMessage.attachments ?? []).map(toPickedAttachment),
      userMessageId: userMessage.id,
      replaceAssistantMessageId: messages[assistantIndex].id,
    });
  }, [messages, regenerateTurn]);

  const setFeedback = useCallback(
    async (message: ChatMessage, feedback: 'like' | 'dislike') => {
      const conversationId = activeIdRef.current;

      if (!user || conversationId === null || message.role !== 'assistant') {
        return;
      }

      const next = message.feedback === feedback ? null : feedback;

      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, feedback: next ?? undefined } : item
        )
      );

      try {
        await store.setMessageFeedback(user.id, conversationId, message.id, next);
        announce(
          next === 'like'
            ? 'Marked as helpful'
            : next === 'dislike'
              ? 'Marked as not helpful'
              : 'Feedback cleared'
        );
      } catch {
        setMessages((current) =>
          current.map((item) =>
            item.id === message.id ? { ...item, feedback: message.feedback } : item
          )
        );
        announce('Could not save feedback');
      }
    },
    [activeIdRef, setMessages, store, user]
  );

  const scrollToLatest = useCallback(() => {
    atBottomRef.current = true;
    setAtBottom(true);
    scrollRef.current?.scrollToEnd({ animated: !reducedMotion });
  }, [reducedMotion]);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nearBottom = isNearBottom(event);

    if (nearBottom !== atBottomRef.current) {
      atBottomRef.current = nearBottom;
      setAtBottom(nearBottom);
    }
  }, []);

  const handleContentSizeChange = useCallback(() => {
    if (!atBottomRef.current || scrollFrameRef.current !== null) {
      return;
    }

    // Streaming emits many content-size changes per second. Coalescing them to
    // one frame keeps the list from fighting the user's scroll.
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      if (atBottomRef.current) {
        scrollRef.current?.scrollToEnd({ animated: false });
      }
    });
  }, []);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current);
      }
    },
    []
  );

  useEffect(() => {
    // useTabletLayout already owns the single keyboard listener. Reuse its
    // state instead of registering another show listener here.
    if (responsive.keyboardVisible && atBottomRef.current) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }, [responsive.keyboardVisible]);

  useEffect(() => {
    const status = turnState.status;

    if (
      announcedTurnRef.current !== status &&
      (status === 'done' || status === 'stopped' || status === 'failed')
    ) {
      const announcement =
        status === 'done'
          ? 'Reply finished.'
          : status === 'stopped'
            ? 'Reply stopped.'
            : 'Reply failed. Retry is available.';

      announce(announcement);
    }

    announcedTurnRef.current = status;
  }, [turnState.status]);

  useEffect(() => {
    if (!buddyNotice) {
      return;
    }

    const timer = setTimeout(() => setBuddyNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [buddyNotice]);

  const historyNavKey = historyParam ? `${promptStamp ?? ''}|${historyParam}` : null;
  const historyOpen =
    !isChannelChat &&
    (historyManualOpen || (historyNavKey !== null && historyDismissedKey !== historyNavKey));

  const isSendingRef = useRef(false);

  useEffect(() => {
    isSendingRef.current = isSending;
  }, [isSending]);

  const hasExplicitTarget = Boolean(conversationParam || newParam);

  const load = useCallback(async () => {
    if (!user) {
      return;
    }

    setLoading(true);

    if (isTaskDetail && lockedConversationId === null) {
      clearActive();
      setLoading(false);
      return;
    }

    try {
      const [list, settings] = await Promise.all([refreshList(), loadAiSettings()]);
      const aiConfigured = isAiConfigured(settings);

      setAiReady(aiConfigured);
      setAiLabel(describeAiMode(settings));
      setWebSearchEnabled(settings.webSearch !== false);

      if (!list) {
        return;
      }

      let currentList = list;

      // A fresh primary chat gets one local welcome. Existing accounts already
      // have conversations, so this never rewrites their history.
      if (
        !isTaskDetail &&
        !isChannelChat &&
        agent.role === 'master' &&
        WELCOME_POLICY.userFirstChat &&
        list.length === 0
      ) {
        try {
          const created = await store.createConversation(user.id, 'New chat', scopeAgentId);
          await ensureWelcomeMessage({
            store,
            userId: user.id,
            conversationId: created.id,
            trigger: 'user-first-chat',
            aiConfigured,
          });
          currentList = (await refreshList()) ?? [created, ...list];
        } catch (welcomeError) {
          console.warn('Could not create the first-chat welcome.', welcomeError);
        }
      }

      if (lockedConversationId !== null) {
        // Locked chats (task detail, channel) keep their single thread.
        await openConversation(lockedConversationId);
      } else if (!hasExplicitTarget && !isSendingRef.current) {
        // F2: only the first focus of a mount/scope may choose a chat, and it
        // never replaces an active one or a running turn.
        await pickInitial(currentList);
      }

      try {
        setActiveBuddy(await getActiveBuddy(db, user.id));
      } catch {
        setActiveBuddy(null);
      }
    } catch (loadError) {
      console.warn('Could not load the agent conversation.', loadError);
      setError(
        loadError instanceof Error ? loadError.message : 'Could not load this conversation.'
      );
    } finally {
      setLoading(false);
    }
  }, [
    agent.role,
    clearActive,
    db,
    hasExplicitTarget,
    isChannelChat,
    isTaskDetail,
    lockedConversationId,
    openConversation,
    pickInitial,
    refreshList,
    scopeAgentId,
    store,
    user,
  ]);

  useFocusEffect(
    useCallback(() => {
      void load();

      // Blurring the screen drops every response still in flight.
      return () => invalidateConversation();
    }, [invalidateConversation, load])
  );

  useEffect(() => {
    if (typeof prompt !== 'string' || !prompt.length) {
      return;
    }

    const key = `${promptStamp ?? ''}:${prompt}`;

    if (handledPromptRef.current === key) {
      return;
    }

    handledPromptRef.current = key;
    setInput(prompt);
  }, [prompt, promptStamp, setInput]);

  useEffect(() => {
    if (
      !user ||
      isTaskDetail ||
      isChannelChat ||
      (!conversationParam && !newParam && !historyParam)
    ) {
      return;
    }

    const key = `${promptStamp ?? ''}|${conversationParam ?? ''}|${newParam ?? ''}|${historyParam ?? ''}`;

    if (handledNavRef.current === key) {
      return;
    }

    handledNavRef.current = key;

    if (historyParam) {
      return;
    }

    const userId = user.id;
    // A newer navigation can start while this one is still awaiting SQLite;
    // only the latest effect may commit the new-chat branch.
    let cancelled = false;
    const live = () => !cancelled;

    if (conversationParam) {
      // F6: the controller validates the id against this user and agent scope
      // before binding it, and falls back with a notice when it is not valid.
      void openFromParam(conversationParam);

      return () => {
        cancelled = true;
      };
    }

    void (async () => {
      try {
        const list = await refreshList();

        if (!live() || !list) return;

        const empty = list.find((item) => item.messageCount === 0 && item.title === 'New chat');
        const target = empty ?? (await store.createConversation(userId, 'New chat', scopeAgentId));

        if (!live()) return;

        adoptConversation(target, {
          conversations: empty ? list : [target, ...list],
          messages: [],
        });
      } catch (createError) {
        if (live()) {
          setError(
            createError instanceof Error ? createError.message : 'Could not start a new chat.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    adoptConversation,
    conversationParam,
    historyParam,
    isChannelChat,
    isTaskDetail,
    newParam,
    openFromParam,
    promptStamp,
    refreshList,
    scopeAgentId,
    store,
    user,
  ]);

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

  const retryMessage = useCallback(() => {
    void retryTurn();
  }, [retryTurn]);

  const keyExtractor = useCallback(
    (item: ChatRow) => `${item.streaming ? 'stream' : item.message.role}-${item.message.id}`,
    []
  );

  const renderChatRow = useCallback(
    ({ item }: ListRenderItemInfo<ChatRow>) => {
      const isNew =
        !reducedMotion &&
        (item.streaming || item.message.createdAt >= mountedAt);

      return (
        <ChatListRow
          item={item}
          structured={isTaskDetail}
          task={detail?.task ?? null}
          animateIn={isNew}
          onRetry={retryMessage}
          onEdit={editMessage}
          onRegenerate={regenerateMessage}
          onFeedback={setFeedback}
          onSuggestion={startFromSuggestion}
        />
      );
    },
    [
      detail?.task,
      editMessage,
      isTaskDetail,
      mountedAt,
      reducedMotion,
      regenerateMessage,
      retryMessage,
      setFeedback,
      startFromSuggestion,
    ]
  );

  const renderListEmpty = useCallback(() => {
    if (loading) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent} />
          <AppText style={styles.loadingText}>Loading conversation…</AppText>
        </View>
      );
    }

    if (channel) {
      return (
        <ChatEmptyState
          title={`# ${channel.name}`}
          description={
            channel.pluginName
              ? `${channel.pluginName} gives this channel its context. Ask anything to start the conversation.`
              : 'This channel keeps one conversation. Ask anything to get started.'
          }
          iconName="chatbubbles-outline"
          showSuggestions={false}
          onSuggestion={startFromSuggestion}
        />
      );
    }

    return (
      <ChatEmptyState
        title={isTaskDetail ? 'No conversation for this task yet' : `Chat with ${agent.name}`}
        description={
          isTaskDetail
            ? 'This task has no linked conversation. Its recorded status is shown in the header.'
            : agent.description
        }
        iconName={isTaskDetail ? 'document-text-outline' : undefined}
        showSuggestions={!isTaskDetail}
        onSuggestion={startFromSuggestion}
      />
    );
  }, [
    agent.description,
    agent.name,
    channel,
    colors.accent,
    isTaskDetail,
    loading,
    startFromSuggestion,
    styles,
  ]);

  const renderListFooter = useCallback(
    () => (
      <>
        {failure && failure.userMessageId === null ? (
          <TurnFailure failure={failure} onRetry={retryMessage} />
        ) : null}
        {isGenerating && !streamedText ? (
          <View accessibilityLiveRegion="polite">
            <ThinkingIndicator
              label={friendlyStepLabel(liveToolEvents[liveToolEvents.length - 1]?.toolName)}
            />
          </View>
        ) : null}
      </>
    ),
    [failure, isGenerating, liveToolEvents, retryMessage, streamedText]
  );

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
  const activeConversation = conversations.find((item) => item.id === activeId) ?? null;
  const activeTitle = activeConversation?.title ?? 'New chat';
  // Channels are master-agent threads; only a master chat with messages can
  // be promoted instead of silently changing a specialist chat's agent.
  const canSaveAsChannel =
    activeConversation !== null &&
    agent.role === 'master' &&
    !isChannelChat &&
    !isSending &&
    (activeConversation.messageCount ?? 0) > 0;

  async function stopCurrentAgent() {
    turn.stop();

    try {
      const report = await permissionManager.stopAgent(activeUser.id, agent.id);
      const lines = [
        `${agent.name} is stopped. No new action can start until you resume it.`,
        `Stop requested for ${report.stopRequested.length} cancellable operation(s); completion is not confirmed.`,
        `Cancelled ${report.cancelledRequests} pending approval(s).`,
        `Revoked ${report.revokedGrants} saved grant(s).`,
      ];

      if (report.uncancellable.length > 0) {
        lines.push(
          `Could not cancel: ${report.uncancellable.join('; ')}. Check the external service before retrying.`
        );
      }

      lines.push('Actions that already finished were not undone.');
      Alert.alert('Agent stopped', lines.join('\n'));
    } catch {
      Alert.alert(
        'Agent stopped',
        `${agent.name} will not start new actions. Some stop details could not be loaded.`
      );
    }
  }

  function closeHistoryPanel() {
    setHistoryManualOpen(false);

    if (historyNavKey !== null) {
      setHistoryDismissedKey(historyNavKey);
    }
  }

  function openHistory() {
    if (isChannelChat) {
      setError(CHANNEL_SINGLE_THREAD_MESSAGE);
      return;
    }

    Keyboard.dismiss();
    setHistoryManualOpen(true);
  }

  function openChatMenu() {
    Keyboard.dismiss();
    setChatMenuVisible(true);
  }

  function closeChatMenu() {
    setChatMenuVisible(false);
  }

  function openRenameDialog() {
    closeChatMenu();
    setRenameVisible(true);
  }

  function openSaveAsChannel() {
    closeChatMenu();
    setSaveChannelVisible(true);
  }

  function openAgentTools() {
    closeChatMenu();
    router.push(`/agents/${encodeURIComponent(agent.id)}/tools` as Href);
  }

  async function saveRename(title: string) {
    setRenameVisible(false);

    if (!activeConversation) {
      return;
    }

    try {
      const updated = await store.renameConversation(
        activeUser.id,
        activeConversation.id,
        title
      );
      updateConversation(updated);
      setError(null);
    } catch {
      setError('Could not rename that chat. Try again.');
    }
  }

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
    turn.reset();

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
    turn.reset();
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
        <View
          style={[
            styles.header,
            responsive.isTablet && styles.contentWide,
            isLandscape && styles.landscapeHeader,
            { paddingTop: insets.top + spacing.sm },
          ]}
        >
          <View style={styles.headerRow}>
            {detail ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to tasks"
                  hitSlop={8}
                  onPress={detail.onBack ?? (() => router.back())}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                >
                  <Ionicons name="arrow-back" size={20} color={colors.text} />
                </Pressable>

                <View style={styles.detailTitleWrap}>
                  <View style={styles.headerTitleWrap}>
                    <AppText
                      accessibilityRole="header"
                      ellipsizeMode="tail"
                      numberOfLines={1}
                      style={styles.headerTitle}
                    >
                      {detail.title}
                    </AppText>
                    <AppText ellipsizeMode="tail" numberOfLines={1} style={styles.headerSubtitle}>
                      <AppText style={{ color: colors.accent }}>● </AppText>
                      {detail.status}
                    </AppText>
                  </View>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Task options"
                  hitSlop={8}
                  onPress={detail.onMenu ?? (() => setDetailMenuVisible(true))}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                >
                  <Ionicons name="ellipsis-vertical" size={19} color={colors.text} />
                </Pressable>
              </>
            ) : channel ? (
              <>
                <SidebarButton onPress={openSidebar} />

                <View style={styles.headerTitleWrap}>
                  <AppText
                    accessibilityRole="header"
                    ellipsizeMode="tail"
                    numberOfLines={1}
                    style={styles.headerTitle}
                  >
                    <AppText style={styles.channelHash}># </AppText>
                    {channel.name}
                  </AppText>
                  {channelBinding ? (
                    <View style={styles.headerSubtitleRow}>
                      <ChannelBindingChip
                        binding={channelBinding}
                        size="header"
                        onPress={
                          channelBindingHref
                            ? () => router.push(channelBindingHref)
                            : undefined
                        }
                        pressHint={
                          channelBindingHref
                            ? 'Opens the plugin bound to this channel'
                            : undefined
                        }
                      />
                      <AppText style={styles.headerSubtitle}>channel</AppText>
                    </View>
                  ) : (
                    <AppText ellipsizeMode="tail" numberOfLines={1} style={styles.headerSubtitle}>
                      Channel
                    </AppText>
                  )}
                </View>
              </>
            ) : (
              <>
                <SidebarButton onPress={openSidebar} />

                <View style={styles.headerTitleWrap}>
                  <AppText
                    accessibilityRole="header"
                    ellipsizeMode="tail"
                    numberOfLines={1}
                    style={styles.headerTitle}
                  >
                    {activeTitle}
                  </AppText>
                  <Pressable
                    accessibilityHint="Opens AI model settings"
                    accessibilityLabel="Open AI model settings"
                    accessibilityRole="button"
                    hitSlop={6}
                    onPress={() => router.navigate('/settings/models')}
                    style={({ pressed }) => [styles.headerSubtitleButton, pressed && styles.pressed]}
                  >
                    <AppText ellipsizeMode="tail" numberOfLines={1} style={styles.headerSubtitle}>
                      {agent.name} · {aiLabel}
                    </AppText>
                    <Ionicons name="chevron-down" size={11} color={colors.textFaint} />
                  </Pressable>
                </View>

                <View style={styles.headerActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="New chat"
                    hitSlop={8}
                    onPress={() => {
                      void startNewChat();
                    }}
                    style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                  >
                    <Ionicons name="create-outline" size={19} color={colors.text} />
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Open chat history"
                    hitSlop={8}
                    onPress={openHistory}
                    style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                  >
                    <Ionicons name="time-outline" size={20} color={colors.text} />
                    {isGenerating || isSending ? <View style={styles.runningDot} /> : null}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Chat options"
                    hitSlop={8}
                    onPress={openChatMenu}
                    style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                  >
                    <Ionicons name="ellipsis-vertical" size={20} color={colors.text} />
                  </Pressable>
                </View>
              </>
            )}
          </View>

          {headerAccessory ? (
            <View style={styles.headerAccessory}>{headerAccessory}</View>
          ) : null}

          {aiReady === false ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.navigate('/settings')}
              style={({ pressed }) => [styles.modeBanner, pressed && styles.pressed]}
            >
              <Ionicons name="key-outline" size={16} color={colors.accent} />
              <AppText style={styles.modeBannerText}>
                Not connected — basic commands only. Connect an AI provider in Settings.
              </AppText>
              <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
            </Pressable>
          ) : null}
          {creatorMode ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setCreatorMode(false)}
              style={({ pressed }) => [styles.modeBanner, pressed && styles.pressed]}
            >
              <Ionicons name="construct" size={16} color={colors.accent} />
              <AppText style={styles.modeBannerText}>Creator mode — cordis tools active</AppText>
              <Ionicons name="close" size={16} color={colors.textFaint} />
            </Pressable>
          ) : null}
        </View>

        <View style={styles.listWrap}>
          <FlatList
            ref={scrollRef}
            testID="chat-message-list"
            data={rows}
            renderItem={renderChatRow}
            keyExtractor={keyExtractor}
            ListEmptyComponent={renderListEmpty}
            ListHeaderComponent={
              rows.length > 0 && contextChip ? <ContextChip chip={contextChip} /> : undefined
            }
            ListFooterComponent={renderListFooter}
            style={styles.flex}
            contentContainerStyle={[
              styles.messageContent,
              responsive.isTablet && styles.contentWide,
              isLandscape && styles.landscapeMessageContent,
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
            showsVerticalScrollIndicator={false}
            onScroll={handleScroll}
            scrollEventThrottle={16}
            onContentSizeChange={handleContentSizeChange}
          />
          {!atBottom && rows.length > 0 ? <JumpToLatest onPress={scrollToLatest} /> : null}
        </View>
      </View>

      <View
        testID="chat-composer-wrap"
        style={[
          styles.composerWrap,
          responsive.isTablet && styles.contentWide,
          isLandscape && styles.landscapeComposer,
          { paddingBottom: composerBottomPadding(responsive.keyboardVisible, bottomInset) },
        ]}
      >
          <DockedBuddyCompanion />

          {buddyNotice ? (
            <View
              accessibilityLiveRegion="polite"
              style={styles.buddyNotice}
              testID="buddy-command-notice"
            >
              <AppText style={styles.buddyNoticeText}>{buddyNotice}</AppText>
            </View>
          ) : null}

          {error || conversationNotice ? (
            <FormError
              message={(error ?? conversationNotice) as string}
              onDismiss={() => {
                setError(null);
                setNotice(null);
              }}
            />
          ) : null}

          {actionableTaskNotice ? (
            <View style={styles.taskBanner} accessibilityLiveRegion="polite">
              <Ionicons name="alert-circle-outline" size={15} color={colors.accent} />
              <View style={styles.taskCopy}>
                <AppText style={styles.taskTitle}>
                  Task ·{' '}
                  {hybridStateLabel(actionableTaskNotice.hybridState) ??
                    taskStatusLabel(actionableTaskNotice.status)}
                </AppText>
                <AppText numberOfLines={2} style={styles.taskReason}>
                  {actionableTaskNotice.reason}
                </AppText>
              </View>
            </View>
          ) : null}

          {agentStopped ? (
            <View style={styles.stoppedBanner}>
              <Ionicons name="stop-circle-outline" size={16} color={colors.danger} />
              <AppText style={styles.stoppedText}>
                {agent.name} is stopped. New actions are blocked until you resume this agent.
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Resume ${agent.name}`}
                onPress={() => {
                  void permissionManager.resumeAgent(activeUser.id, agent.id);
                }}
                style={styles.resumeButton}
              >
                <AppText style={styles.resumeText}>Resume</AppText>
              </Pressable>
            </View>
          ) : null}

          <Composer
            value={input}
            onChangeText={setInput}
            onSend={() => {
              void send();
            }}
            canSend={canSend}
            isSending={isSending}
            onStop={() => {
              void stopCurrentAgent();
            }}
            placeholder="Message"
            attachments={attachments}
            onRemoveAttachment={(id) =>
              setAttachments((current) => current.filter((item) => item.id !== id))
            }
            showAddMenu={showAddMenu} onAdd={openAddSheet}
            onOpenVoiceMode={() => { voice.cancel(true); router.push({ pathname: '/voice', params: activeId !== null ? { c: String(activeId) } : {} }); }} voice={voice}
            compact={isLandscape}
            onBuddyCommandHint={(command) => setInput(command)}
            mentionOptions={mentionCandidates}
            mentions={mentionResolution.mentions}
            mentionNotice={mentionNotice}
            onRemoveMention={(pluginId) =>
              setInput(removePluginMentionTokens(input, pluginId, mentionCandidates))
            }
          />
        </View>

      {showAddMenu ? (
        <AddToChatSheet
          visible={addSheetOpen}
          onClose={closeAddSheet}
          onCamera={() => {
            void attachFromSheet(pickCamera);
          }}
          onPhotos={() => {
            void attachFromSheet(pickImages);
          }}
          onFiles={() => {
            void attachFromSheet(pickDocuments);
          }}
          projectScopes={projectScopes}
          selectedProject={selectedProject}
          onSelectProject={setSelectedProject}
          webSearchEnabled={webSearchEnabled}
          onToggleWebSearch={(enabled) => {
            void toggleWebSearch(enabled);
          }}
          onOpenConnectors={openConnectors}
          attachmentCount={attachments.length}
          onDictate={() => { closeAddSheet(); void voice.start(input); }} dictateAvailable={voice.available !== false}
        />
      ) : null}

      <ChatHistoryPanel
        visible={historyOpen}
        conversations={conversations}
        activeId={activeId}
        busy={isSending}
        onClose={closeHistoryPanel}
        onSelect={(conversation) => {
          void selectConversation(conversation);
        }}
        onNew={() => {
          void startNewChat();
        }}
        onDelete={confirmDeleteConversation}
      />

      {detail ? null : (
        <ChatOptionsMenu
          visible={chatMenuVisible}
          canManageConversation={activeConversation !== null && !isSending && !isChannelChat}
          allowConversationSwitching={!isChannelChat}
          allowCreatorMode={allowCreatorMode}
          creatorMode={creatorMode}
          onClose={closeChatMenu}
          onRename={openRenameDialog}
          onSaveAsChannel={isChannelChat ? undefined : openSaveAsChannel}
          saveAsChannelDisabled={!canSaveAsChannel}
          onDelete={() => {
            closeChatMenu();

            if (activeConversation) {
              confirmDeleteConversation(activeConversation);
            }
          }}
          onNew={() => {
            closeChatMenu();
            void startNewChat();
          }}
          onHistory={() => {
            closeChatMenu();
            openHistory();
          }}
          onModelSettings={() => {
            closeChatMenu();
            router.navigate('/settings/models');
          }}
          onTools={openAgentTools}
          onToggleCreatorMode={() => setCreatorMode((current) => !current)}
        />
      )}

      {detail || !renameVisible ? null : (
        <ChatRenameDialog
          visible
          title={activeTitle}
          onCancel={() => setRenameVisible(false)}
          onSave={(title) => {
            void saveRename(title);
          }}
        />
      )}

      {detail || isChannelChat || !saveChannelVisible || !activeConversation ? null : (
        <ChannelEditorSheet
          key={`save-as-channel:${activeConversation.id}`}
          visible
          mode="create"
          initialName={fitChannelName(activeTitle)}
          onClose={() => setSaveChannelVisible(false)}
          onSubmit={async (input) => {
            const created = await saveConversationAsChannel(activeConversation.id, input);
            setSaveChannelVisible(false);
            setError(null);
            router.navigate(`/channels/${encodeURIComponent(created.id)}` as Href);
          }}
        />
      )}

      {detail ? (
        <Modal
          visible={detailMenuVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setDetailMenuVisible(false)}
        >
          <View style={styles.menuBackdrop}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close task options"
              style={StyleSheet.absoluteFill}
              onPress={() => setDetailMenuVisible(false)}
            />
            <View style={styles.menuCard}>
              {detail.actions?.map((action) => {
                const tone = action.tone ?? 'default';
                const color =
                  tone === 'success'
                    ? colors.success
                    : tone === 'danger'
                      ? colors.danger
                      : colors.text;

                return (
                  <Pressable
                    key={action.id}
                    accessibilityRole="button"
                    accessibilityLabel={action.label}
                    accessibilityState={{ disabled: action.disabled }}
                    disabled={action.disabled}
                    onPress={() => {
                      setDetailMenuVisible(false);
                      action.onPress();
                    }}
                    style={({ pressed }) => [
                      styles.menuItem,
                      pressed && styles.pressed,
                      action.disabled && styles.menuItemDisabled,
                    ]}
                  >
                    <Ionicons name={action.icon} size={18} color={color} />
                    <AppText
                      style={[
                        styles.menuText,
                        tone === 'success' && { color: colors.success },
                        tone === 'danger' && { color: colors.danger },
                      ]}
                    >
                      {action.label}
                    </AppText>
                  </Pressable>
                );
              })}
              {lockedConversationId !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open full conversation"
                  onPress={() => {
                    setDetailMenuVisible(false);
                    router.push({
                      pathname: '/chat',
                      params: { c: String(lockedConversationId) },
                    } as Href);
                  }}
                  style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
                >
                  <Ionicons name="chatbubble-outline" size={18} color={colors.text} />
                  <AppText style={styles.menuText}>Open full conversation</AppText>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close options"
                onPress={() => setDetailMenuVisible(false)}
                style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}
              >
                <Ionicons name="close-outline" size={18} color={colors.text} />
                <AppText style={styles.menuText}>Close</AppText>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
      <BuddyProfileCard
        buddy={activeBuddy}
        onClose={() => setBuddyCardVisible(false)}
        onGenerateSoul={activeBuddy ? handleGenerateBuddySoul : undefined}
        onNotice={handleBuddyCardNotice}
        petPulse={buddyPetPulse}
        soul={activeBuddy && buddySoul?.buddyId === activeBuddy.id ? buddySoul : null}
        soulPending={buddySoulPending}
        visible={buddyCardVisible}
      />
    </KeyboardAvoidingView>
  );
}
