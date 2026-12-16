import { useFocusEffect } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';

import { isAiConfigured, loadAiSettings } from '@/engine/ai/settings';
import { getActiveBuddy } from '@/engine/buddy/store';
import type { ChatMessage, ChatStore, Conversation } from '@/engine/chat/chat';

import { describeAiMode } from '../chatViewHelpers';
import { WELCOME_POLICY, ensureWelcomeMessage } from '../../state/welcome';

type UseChatThreadLoadOptions = {
  user: { id: number; name: string } | null;
  db: SQLiteDatabase;
  store: ChatStore;
  scopeAgentId: string;
  agentRole: string;
  isSending: boolean;
  isTaskDetail: boolean;
  isChannelChat: boolean;
  lockedConversationId: number | null;
  prompt?: string;
  promptStamp?: string;
  conversationParam?: string;
  newParam?: string;
  historyParam?: string;
  refreshList: () => Promise<Conversation[] | null>;
  openConversation: (id: number) => Promise<unknown>;
  openFromParam: (raw: string) => Promise<unknown>;
  pickInitial: (list: Conversation[], options?: { isBusy?: boolean }) => Promise<void>;
  clearActive: () => void;
  adoptConversation: (
    conversation: Conversation,
    options?: { conversations?: Conversation[]; messages?: ChatMessage[] }
  ) => void;
  invalidateConversation: () => void;
  setActiveBuddy: (
    buddy: Awaited<ReturnType<typeof getActiveBuddy>>
  ) => void;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setAiReady: Dispatch<SetStateAction<boolean | null>>;
  setAiLabel: Dispatch<SetStateAction<string>>;
  setWebSearchEnabled: Dispatch<SetStateAction<boolean>>;
  setInput: (text: string) => void;
};

export function useChatThreadLoad({
  user,
  db,
  store,
  scopeAgentId,
  agentRole,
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
}: UseChatThreadLoadOptions) {
  const handledPromptRef = useRef<string | null>(null);
  const handledNavRef = useRef<string | null>(null);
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
        agentRole === 'master' &&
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
    agentRole,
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
    setActiveBuddy,
    setAiLabel,
    setAiReady,
    setError,
    setLoading,
    setWebSearchEnabled,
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
    setError,
    store,
    user,
  ]);
}
