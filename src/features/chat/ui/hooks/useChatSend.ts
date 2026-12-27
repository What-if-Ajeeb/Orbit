import type { SQLiteDatabase } from 'expo-sqlite';
import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { Alert } from 'react-native';

import { detectBuddyAddress, buddyWatcherInstruction } from '@/engine/buddy/address';
import { parseBuddyCommand, type BuddyCommand } from '@/engine/buddy/commands';
import {
  publishAddressedByName,
  publishChatMessageSent,
} from '@/engine/buddy/event-sources';
import { setBuddyTyping } from '@/engine/buddy/runtime-state';
import { getActiveBuddy } from '@/engine/buddy/store';
import type { ChatMessage, ChatStore, Conversation } from '@/engine/chat/chat';
import { isTaskNoticeActionable, type ChatTurnPayload } from '@/engine/chat/chat-turn';
import {
  WORKSPACE_PROJECT_ID,
  WORKSPACE_PROJECT_LABEL,
  type ChatProjectScope,
} from '@/engine/chat/project-scopes';
import { permissionManager, type AgentIdentity } from '@/engine/permissions/index';
import {
  buildPluginTurnContext,
  type PluginMentionCandidate,
} from '@/engine/plugins/mentions';
import { useChatTurn } from '@/features/chat/hooks/useChatTurn';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import type { Channel } from '@/engine/channels/types';
import { announce } from '@/platform/observability/announcements';

import type { ChannelChatHeader } from '../AgentChatView.types';
import { buddyAddressNames, lastIndexWhere, toPickedAttachment } from '../chatViewHelpers';

type UseChatSendOptions = {
  db: SQLiteDatabase;
  user: { id: number; name: string } | null;
  agent: AgentIdentity;
  scopeAgentId: string;
  channel: ChannelChatHeader | null;
  store: ChatStore;
  activeIdRef: MutableRefObject<number | null>;
  adoptConversation: (conversation: Conversation) => void;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  mergeMessages: (messages: ChatMessage[]) => void;
  refreshConversations: () => Promise<void>;
  setAiReady: Dispatch<SetStateAction<boolean | null>>;
  setAiLabel: Dispatch<SetStateAction<string>>;
  selectedProject: ChatProjectScope | null;
  allowCreatorMode: boolean;
  creatorMode: boolean;
  includeMainChannelIndex: boolean;
  channels: readonly Channel[] | null | undefined;
  mentionCandidates: PluginMentionCandidate[];
  input: string;
  attachments: PickedAttachment[];
  clearDraft: () => void;
  setAttachments: Dispatch<SetStateAction<PickedAttachment[]>>;
  cancelVoice: () => void;
  activeBuddy: Awaited<ReturnType<typeof getActiveBuddy>>;
  setActiveBuddy: (buddy: Awaited<ReturnType<typeof getActiveBuddy>>) => void;
  buddyThinking: boolean;
  buddySoulPending: boolean;
  handleBuddyCommand: (command: BuddyCommand) => Promise<void>;
  runBuddyAsk: (
    buddy: NonNullable<Awaited<ReturnType<typeof getActiveBuddy>>>,
    originalText: string
  ) => Promise<void>;
  messages: ChatMessage[];
};

async function persistFeedback({
  message,
  feedback,
  user,
  conversationId,
  setMessages,
  store,
}: {
  message: ChatMessage;
  feedback: 'like' | 'dislike';
  user: { id: number; name: string } | null;
  conversationId: number | null;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  store: ChatStore;
}): Promise<void> {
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
}

async function stopAgentSession({
  stop,
  user,
  agent,
}: {
  stop: () => void;
  user: { id: number; name: string } | null;
  agent: AgentIdentity;
}): Promise<void> {
  stop();

  if (!user) {
    return;
  }

  try {
    const report = await permissionManager.stopAgent(user.id, agent.id);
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

export function useChatSend({
  db,
  user,
  agent,
  scopeAgentId,
  channel,
  store,
  activeIdRef,
  adoptConversation,
  setMessages,
  mergeMessages,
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
}: UseChatSendOptions) {
  const activeBuddyRef = useRef(activeBuddy);

  useEffect(() => {
    activeBuddyRef.current = activeBuddy;
  }, [activeBuddy]);

  const turn = useChatTurn({
    db,
    user,
    agent,
    scopeAgentId,
    channelId: channel?.id ?? null,
    store,
    activeIdRef,
    onConversationCreated: adoptConversation,
    onMessagesChanged: mergeMessages,
    onConversationsRefreshed: refreshConversations,
    onSettingsLoaded: (configured, label) => {
      setAiReady(configured);
      setAiLabel(label);
    },
    getTurnContext: (text) => {
      const pluginTurn = buildPluginTurnContext(text, mentionCandidates, {
        includeUnmentionedLocal: channel?.onlyBoundPluginTools !== true,
      });
      const pluginContextNotes = [...pluginTurn.pluginContextNotes];
      const currentBuddy = activeBuddyRef.current;
      if (currentBuddy) {
        const address = detectBuddyAddress(text, buddyAddressNames(currentBuddy));
        if (address.matched && !address.vocative) {
          pluginContextNotes.push(buddyWatcherInstruction(address.name));
        }
      }

      return {
        projectId: selectedProject?.id ?? WORKSPACE_PROJECT_ID,
        projectLabel: selectedProject?.label ?? WORKSPACE_PROJECT_LABEL,
        creatorMode: allowCreatorMode && creatorMode,
        channelPurpose: channel?.purpose ?? null,
        mainChannelIndex: includeMainChannelIndex && !channel ? (channels ?? []) : null,
        channelPluginId: channel?.pluginId ?? null,
        onlyBoundPluginTools: channel?.onlyBoundPluginTools === true,
        mentionedPlugins: pluginTurn.mentionedPlugins,
        pluginContextNotes,
      };
    },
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

  const announcedTurnRef = useRef<string | null>(null);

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
      setBuddyTyping(false);

      const occurrence = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      if (text && attachments.length === 0 && user) {
        try {
          const buddy = activeBuddy ?? (await getActiveBuddy(db, user.id));
          if (buddy) {
            activeBuddyRef.current = buddy;
            setActiveBuddy(buddy);
            const address = detectBuddyAddress(text, buddyAddressNames(buddy));
            if (address.matched && address.vocative) {
              publishAddressedByName({ userId: user.id, occurrenceId: occurrence });
              await runBuddyAsk(buddy, text);
              return;
            }
          }
        } catch {
          // A failed Buddy lookup must never prevent the agent from answering.
        }
        publishChatMessageSent({ userId: user.id, occurrenceId: occurrence });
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
      setActiveBuddy,
      setAttachments,
      user,
    ]
  );

  const startFromSuggestion = useCallback(
    (prompt: string) => {
      void send(prompt);
    },
    [send]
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
      await persistFeedback({
        message,
        feedback,
        user,
        conversationId: activeIdRef.current,
        setMessages,
        store,
      });
    },
    [activeIdRef, setMessages, store, user]
  );

  const retryMessage = useCallback(() => {
    void retryTurn();
  }, [retryTurn]);

  async function stopCurrentAgent() {
    await stopAgentSession({ stop: turn.stop, user, agent });
  }

  return {
    actionableTaskNotice,
    failure,
    isGenerating,
    isSending,
    liveToolEvents,
    regenerateMessage,
    reset: turn.reset,
    retryMessage,
    send,
    setFeedback,
    startFromSuggestion,
    stopCurrentAgent,
    streamedText,
    turnState,
  };
}
