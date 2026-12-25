import type { Href } from 'expo-router';
import { Alert } from 'react-native';

import type { Conversation } from '@/engine/chat/chat';
import { mergeAttachments, type PickedAttachment } from '@/engine/chat/chat-attachments';
import { setWebSearchPreference } from '@/engine/chat/chat-preferences';
import type { AgentIdentity } from '@/engine/permissions/index';

import { ALREADY_NEW_CHAT_MESSAGE, CHANNEL_SINGLE_THREAD_MESSAGE } from '../chatViewHelpers';

type StartNewChatOutcome =
  | { status: 'already-new' }
  | { status: 'created'; conversation: Conversation }
  | { status: 'failed'; message: string };

type UseChatScreenActionsOptions = {
  activeId: number | null;
  activeIdRef: React.MutableRefObject<number | null>;
  activeUser: { id: number };
  agent: AgentIdentity;
  agentStopped: boolean;
  attachments: PickedAttachment[];
  buddyThinking: boolean;
  closeHistoryPanel: () => void;
  db: Parameters<typeof setWebSearchPreference>[0];
  input: string;
  isChannelChat: boolean;
  isSending: boolean;
  isTaskDetail: boolean;
  openConversation: (id: number) => Promise<unknown>;
  removeStoredConversation: (conversation: Conversation) => Promise<void>;
  resetTurn: () => void;
  router: { navigate: (href: Href) => void };
  scopeAgentId: string;
  send: (text?: string) => Promise<void>;
  setAddSheetOpen: (open: boolean) => void;
  setAttachments: React.Dispatch<React.SetStateAction<PickedAttachment[]>>;
  setError: (error: string | null) => void;
  setWebSearchEnabled: (enabled: boolean) => void;
  startNewChatState: () => Promise<StartNewChatOutcome>;
};

export function useChatScreenActions({
  activeId,
  activeIdRef,
  activeUser,
  agent,
  agentStopped,
  attachments,
  buddyThinking,
  closeHistoryPanel,
  db,
  input,
  isChannelChat,
  isSending,
  isTaskDetail,
  openConversation,
  removeStoredConversation,
  resetTurn,
  router,
  scopeAgentId,
  send,
  setAddSheetOpen,
  setAttachments,
  setError,
  setWebSearchEnabled,
  startNewChatState,
}: UseChatScreenActionsOptions) {
  const canSend =
    (!isTaskDetail || activeId !== null) &&
    !isSending &&
    !buddyThinking &&
    !agentStopped &&
    (input.trim().length > 0 || attachments.length > 0);

  function openAddSheet() {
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

  return {
    addPicked,
    attachFromSheet,
    canSend,
    closeAddSheet,
    confirmDeleteConversation,
    openAddSheet,
    openConnectors,
    removeConversation,
    selectConversation,
    startNewChat,
    toggleWebSearch,
  };
}
