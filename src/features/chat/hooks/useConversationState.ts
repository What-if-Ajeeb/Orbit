import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';

import type { ChatMessage, ChatStore, Conversation } from '@/engine/chat/chat';

import { mergeMessagePages } from './chatMessagePages';

/**
 * One controller for the open conversation, its messages and the history list.
 *
 * Every asynchronous load carries a monotonically increasing request token.
 * Its result is applied only while that token is still the latest for its lane
 * and - for message loads - while the active conversation is still the one it
 * was requested for. Unmount and focus changes bump the tokens, so a slow
 * response can never overwrite a newer chat.
 */

export type ConversationLane = 'list' | 'messages';

export type ConversationState = {
  activeId: number | null;
  messages: ChatMessage[];
  conversations: Conversation[];
  /** Latest list request token; older list responses are discarded. */
  listToken: number;
  /** Latest message request token; older message responses are discarded. */
  messagesToken: number;
  /** True once the initial conversation was chosen for this mount/scope. */
  initialPickDone: boolean;
  /** Short notice for a rejected ?c= link or a failed load. */
  notice: string | null;
};

export type ConversationAction =
  | { type: 'requestStarted'; lane: ConversationLane; token: number }
  | { type: 'invalidated'; token: number }
  | { type: 'listLoaded'; token: number; conversations: Conversation[] }
  | {
      type: 'activeSet';
      id: number | null;
      messages?: ChatMessage[];
      initialPickDone?: boolean;
    }
  | { type: 'messagesLoaded'; token: number; id: number; messages: ChatMessage[] }
  | { type: 'initialOpened'; token: number; id: number; messages: ChatMessage[] }
  | { type: 'messagesSet'; messages: ChatMessage[] }
  | { type: 'messagesUpdate'; updater: (current: ChatMessage[]) => ChatMessage[] }
  | {
      type: 'conversationAdopted';
      conversation: Conversation;
      conversations?: Conversation[];
      messages?: ChatMessage[];
    }
  | { type: 'conversationUpdated'; conversation: Conversation }
  | { type: 'noticeSet'; notice: string | null }
  | { type: 'initialPickMarked' }
  | { type: 'scopeChanged' };

export const initialConversationState: ConversationState = {
  activeId: null,
  messages: [],
  conversations: [],
  listToken: 0,
  messagesToken: 0,
  initialPickDone: false,
  notice: null,
};

function highest(current: number, next: number): number {
  return next > current ? next : current;
}

export function conversationReducer(
  state: ConversationState,
  action: ConversationAction
): ConversationState {
  switch (action.type) {
    case 'requestStarted':
      return action.lane === 'list'
        ? { ...state, listToken: highest(state.listToken, action.token) }
        : { ...state, messagesToken: highest(state.messagesToken, action.token) };
    case 'invalidated':
      return {
        ...state,
        listToken: highest(state.listToken, action.token),
        messagesToken: highest(state.messagesToken, action.token),
      };
    case 'listLoaded':
      // A focus refresh may update the list, never the open conversation.
      return action.token === state.listToken
        ? { ...state, conversations: action.conversations }
        : state;
    case 'activeSet':
      return {
        ...state,
        activeId: action.id,
        ...(action.messages ? { messages: action.messages } : {}),
        ...(action.initialPickDone !== undefined
          ? { initialPickDone: action.initialPickDone }
          : {}),
      };
    case 'messagesLoaded':
      return action.token === state.messagesToken && action.id === state.activeId
        ? { ...state, messages: action.messages }
        : state;
    case 'initialOpened':
      return action.token === state.messagesToken &&
        state.activeId === null &&
        !state.initialPickDone
        ? {
            ...state,
            activeId: action.id,
            messages: action.messages,
            initialPickDone: true,
          }
        : state;
    case 'messagesSet':
      return { ...state, messages: action.messages };
    case 'messagesUpdate':
      // The updater is the same pure function useState would receive.
      return { ...state, messages: action.updater(state.messages) };
    case 'conversationAdopted':
      return {
        ...state,
        activeId: action.conversation.id,
        initialPickDone: true,
        messages: action.messages ?? state.messages,
        conversations:
          action.conversations ??
          [
            action.conversation,
            ...state.conversations.filter((item) => item.id !== action.conversation.id),
          ],
      };
    case 'conversationUpdated':
      return {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === action.conversation.id ? action.conversation : item
        ),
      };
    case 'noticeSet':
      return { ...state, notice: action.notice };
    case 'initialPickMarked':
      return state.initialPickDone ? state : { ...state, initialPickDone: true };
    case 'scopeChanged':
      // Keep the tokens monotonic; everything else belongs to the old scope.
      return {
        ...initialConversationState,
        listToken: state.listToken,
        messagesToken: state.messagesToken,
      };
  }
}

export type StartNewChatOutcome =
  | { status: 'created'; conversation: Conversation }
  | { status: 'already-new' }
  | { status: 'failed'; message: string };

export type OpenParamOutcome = 'opened' | 'fallback' | 'ignored';

export type UseConversationStateOptions = {
  store: ChatStore;
  userId: number | null;
  /** Agent scope: a `?c=` conversation outside it is never opened. */
  scopeKey: string;
};

export type ConversationController = {
  activeId: number | null;
  messages: ChatMessage[];
  conversations: Conversation[];
  notice: string | null;
  /** Mirrors activeId synchronously for the turn engine. */
  activeIdRef: MutableRefObject<number | null>;
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setNotice: (notice: string | null) => void;
  /** Refreshes the history list; null when a newer request superseded it. */
  refreshList: () => Promise<Conversation[] | null>;
  /** Loads messages for `id` (default: the active chat) with a staleness guard. */
  reloadMessages: (id?: number | null) => Promise<boolean>;
  /** Binds and loads a conversation. Already-active chats are left untouched. */
  openConversation: (
    id: number,
    options?: { messages?: ChatMessage[]; force?: boolean }
  ) => Promise<boolean>;
  /** Validates a `?c=` parameter against this user and agent scope. */
  openFromParam: (raw: string) => Promise<OpenParamOutcome>;
  /** Creates a chat and opens it; the caller owns the "already new" copy. */
  startNewChat: () => Promise<StartNewChatOutcome>;
  adoptConversation: (
    conversation: Conversation,
    options?: { conversations?: Conversation[]; messages?: ChatMessage[] }
  ) => void;
  updateConversation: (conversation: Conversation) => void;
  removeConversation: (conversation: Conversation) => Promise<void>;
  /** Picks the last used chat once per mount/scope; never overrides a chat. */
  pickInitial: (list: Conversation[], options?: { isBusy?: boolean }) => Promise<void>;
  /** Clears the open conversation (task detail without a linked chat). */
  clearActive: () => void;
  /** Drops every pending load without starting a new one. */
  invalidate: () => void;
  /**
   * Loads one older page. Returns null when the request was skipped (not
   * ready, already loading, or the active chat changed) and the page count
   * when it completed; 0 means the start of the chat was reached.
   */
  loadOlderMessages: () => Promise<number | null>;
  /** Merges turn updates without dropping pages loaded above them. */
  mergeMessages: (messages: ChatMessage[]) => void;
};

export const MESSAGE_PAGE_SIZE = 60;

export const INVALID_CHAT_NOTICE = 'That chat is not available on this account.';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function useConversationState({
  store,
  userId,
  scopeKey,
}: UseConversationStateOptions): ConversationController {
  const [state, dispatch] = useReducer(conversationReducer, initialConversationState);

  const activeIdRef = useRef<number | null>(null);
  const loadingOlderRef = useRef<Set<number>>(new Set());
  const conversationsRef = useRef<Conversation[]>([]);
  const initialPickDoneRef = useRef(false);
  const scopeRef = useRef(scopeKey);
  const nextTokenRef = useRef(0);
  const laneTokensRef = useRef<{ list: number; messages: number }>({
    list: 0,
    messages: 0,
  });

  const beginRequest = useCallback((lane: ConversationLane) => {
    nextTokenRef.current += 1;
    laneTokensRef.current[lane] = nextTokenRef.current;
    dispatch({ type: 'requestStarted', lane, token: nextTokenRef.current });
    return nextTokenRef.current;
  }, []);

  const isCurrent = useCallback(
    (lane: ConversationLane, token: number) => laneTokensRef.current[lane] === token,
    []
  );

  /** Drops pending message loads; used whenever another chat becomes active. */
  const supersedeMessages = useCallback(() => {
    nextTokenRef.current += 1;
    laneTokensRef.current.messages = nextTokenRef.current;
    dispatch({ type: 'requestStarted', lane: 'messages', token: nextTokenRef.current });
  }, []);

  /** Invalidates pending loads without touching React state (safe on unmount). */
  const dropPending = useCallback(() => {
    nextTokenRef.current += 1;
    laneTokensRef.current.list = nextTokenRef.current;
    laneTokensRef.current.messages = nextTokenRef.current;
  }, []);

  const invalidate = useCallback(() => {
    dropPending();
    dispatch({ type: 'invalidated', token: nextTokenRef.current });
  }, [dropPending]);

  // A late response after unmount must not reach a state update.
  useEffect(() => () => dropPending(), [dropPending]);

  // A new agent scope starts from a clean conversation state.
  useEffect(() => {
    if (scopeRef.current === scopeKey) {
      return;
    }

    scopeRef.current = scopeKey;
    invalidate();
    initialPickDoneRef.current = false;
    activeIdRef.current = null;
    conversationsRef.current = [];
    dispatch({ type: 'scopeChanged' });
  }, [invalidate, scopeKey]);

  const setMessages = useCallback<Dispatch<SetStateAction<ChatMessage[]>>>((next) => {
    if (typeof next === 'function') {
      dispatch({
        type: 'messagesUpdate',
        updater: next as (current: ChatMessage[]) => ChatMessage[],
      });
      return;
    }

    dispatch({ type: 'messagesSet', messages: next });
  }, []);

  const setNotice = useCallback((notice: string | null) => {
    dispatch({ type: 'noticeSet', notice });
  }, []);

  const refreshList = useCallback(async (): Promise<Conversation[] | null> => {
    if (userId === null) {
      return null;
    }

    const token = beginRequest('list');

    try {
      const list = await store.listConversations(userId, 50, scopeKey, {
        excludeChannels: true,
      });

      if (!isCurrent('list', token)) {
        return null;
      }

      dispatch({ type: 'listLoaded', token, conversations: list });
      conversationsRef.current = list;
      return list;
    } catch (error) {
      if (isCurrent('list', token)) {
        dispatch({
          type: 'noticeSet',
          notice: errorMessage(error, 'Could not load your chats.'),
        });
      }
      return null;
    }
  }, [beginRequest, isCurrent, scopeKey, store, userId]);

  const reloadMessages = useCallback(
    async (id: number | null = activeIdRef.current): Promise<boolean> => {
      if (userId === null || id === null) {
        return false;
      }

      const token = beginRequest('messages');

      try {
        const messages = await store.listMessages(userId, id, MESSAGE_PAGE_SIZE);

        if (!isCurrent('messages', token) || activeIdRef.current !== id) {
          return false;
        }

        dispatch({ type: 'messagesLoaded', token, id, messages });
        return true;
      } catch (error) {
        if (isCurrent('messages', token) && activeIdRef.current === id) {
          dispatch({
            type: 'noticeSet',
            notice: errorMessage(error, 'Could not load that chat.'),
          });
        }
        return false;
      }
    },
    [beginRequest, isCurrent, store, userId]
  );

  const openConversation = useCallback(
    async (
      id: number,
      options?: { messages?: ChatMessage[]; force?: boolean }
    ): Promise<boolean> => {
      if (userId === null) {
        return false;
      }

      // F2: a valid, already-open chat keeps its messages (and a streaming turn).
      if (activeIdRef.current === id && options?.messages === undefined && !options?.force) {
        return true;
      }

      supersedeMessages();
      activeIdRef.current = id;
      initialPickDoneRef.current = true;
      dispatch({ type: 'activeSet', id, messages: options?.messages, initialPickDone: true });
      return reloadMessages(id);
    },
    [reloadMessages, supersedeMessages, userId]
  );

  const markInitialPickDone = useCallback(() => {
    initialPickDoneRef.current = true;
    dispatch({ type: 'initialPickMarked' });
  }, []);

  const pickInitial = useCallback(
    async (list: Conversation[], options?: { isBusy?: boolean }): Promise<void> => {
      if (userId === null || initialPickDoneRef.current || activeIdRef.current !== null) {
        markInitialPickDone();
        return;
      }

      // A running turn owns the visible messages; focus must leave them alone.
      if (options?.isBusy) {
        return;
      }

      const target = list.find((item) => item.messageCount > 0) ?? list[0] ?? null;
      initialPickDoneRef.current = true;

      if (!target) {
        dispatch({ type: 'initialPickMarked' });
        return;
      }

      const token = beginRequest('messages');

      try {
        const messages = await store.listMessages(userId, target.id, MESSAGE_PAGE_SIZE);

        if (!isCurrent('messages', token)) {
          return;
        }

        activeIdRef.current = target.id;
        dispatch({ type: 'initialOpened', token, id: target.id, messages });
      } catch (error) {
        if (isCurrent('messages', token)) {
          dispatch({
            type: 'noticeSet',
            notice: errorMessage(error, 'Could not load that chat.'),
          });
        }
      }
    },
    [beginRequest, isCurrent, markInitialPickDone, store, userId]
  );

  const openFromParam = useCallback(
    async (raw: string): Promise<OpenParamOutcome> => {
      if (userId === null) {
        return 'ignored';
      }

      const id = Number(raw);
      const token = beginRequest('messages');

      const fallBack = async (): Promise<OpenParamOutcome> => {
        const list = await store.listConversations(userId, 50, scopeKey, {
          excludeChannels: true,
        });

        if (!isCurrent('messages', token)) {
          return 'ignored';
        }

        const fallback = list.find((item) => item.messageCount > 0) ?? list[0] ?? null;

        activeIdRef.current = fallback?.id ?? null;
        initialPickDoneRef.current = true;
        dispatch({
          type: 'activeSet',
          id: fallback?.id ?? null,
          messages: [],
          initialPickDone: true,
        });
        setNotice(INVALID_CHAT_NOTICE);

        if (fallback) {
          await reloadMessages(fallback.id);
          // Keep the history list in sync with the chat we fell back to.
          await refreshList();
        }

        return 'fallback';
      };

      if (!Number.isFinite(id)) {
        return fallBack();
      }

      try {
        // F6: validate before binding the composer to the id. A deleted or
        // foreign conversation link must not open an empty, unwritable thread.
        const conversation = await store.getConversation(userId, id);

        if (!isCurrent('messages', token)) {
          return 'ignored';
        }

        if (!conversation || conversation.agentId !== scopeKey) {
          return fallBack();
        }

        activeIdRef.current = id;
        initialPickDoneRef.current = true;
        dispatch({ type: 'activeSet', id, messages: [], initialPickDone: true });

        const messages = await store.listMessages(userId, id, MESSAGE_PAGE_SIZE);

        if (!isCurrent('messages', token) || activeIdRef.current !== id) {
          return 'ignored';
        }

        dispatch({ type: 'messagesLoaded', token, id, messages });
        return 'opened';
      } catch (error) {
        if (isCurrent('messages', token)) {
          setNotice(errorMessage(error, 'Could not open that chat.'));
        }
        return 'ignored';
      }
    },
    [beginRequest, isCurrent, refreshList, reloadMessages, scopeKey, setNotice, store, userId]
  );

  const adoptConversation = useCallback(
    (
      conversation: Conversation,
      options?: { conversations?: Conversation[]; messages?: ChatMessage[] }
    ) => {
      supersedeMessages();
      activeIdRef.current = conversation.id;
      initialPickDoneRef.current = true;
      const nextConversations =
        options?.conversations ??
        [
          conversation,
          ...conversationsRef.current.filter((item) => item.id !== conversation.id),
        ];
      conversationsRef.current = nextConversations;
      dispatch({
        type: 'conversationAdopted',
        conversation,
        conversations: nextConversations,
        ...(options?.messages ? { messages: options.messages } : {}),
      });
    },
    [supersedeMessages]
  );

  const startNewChat = useCallback(async (): Promise<StartNewChatOutcome> => {
    if (userId === null) {
      return { status: 'failed', message: 'Sign in to start a chat.' };
    }

    const current = conversationsRef.current.find((item) => item.id === activeIdRef.current);

    // F3 owns the final blank-chat rules; PR1 keeps today's copy and decision.
    if (!current || (current.messageCount === 0 && current.title === 'New chat')) {
      return { status: 'already-new' };
    }

    try {
      const created = await store.createConversation(userId, 'New chat', scopeKey);
      adoptConversation(created, { messages: [] });
      return { status: 'created', conversation: created };
    } catch (error) {
      return {
        status: 'failed',
        message: errorMessage(error, 'Could not start a new chat.'),
      };
    }
  }, [adoptConversation, scopeKey, store, userId]);

  const updateConversation = useCallback((conversation: Conversation) => {
    conversationsRef.current = conversationsRef.current.map((item) =>
      item.id === conversation.id ? conversation : item
    );
    dispatch({ type: 'conversationUpdated', conversation });
  }, []);

  const removeConversation = useCallback(
    async (conversation: Conversation): Promise<void> => {
      if (userId === null) {
        return;
      }

      try {
        await store.deleteConversation(userId, conversation.id);
        const list = await refreshList();

        if (!list || conversation.id !== activeIdRef.current) {
          return;
        }

        if (list.length === 0) {
          activeIdRef.current = null;
          dispatch({ type: 'activeSet', id: null, messages: [] });
          return;
        }

        await openConversation(list[0].id, { messages: [] });
      } catch (error) {
        dispatch({
          type: 'noticeSet',
          notice: errorMessage(error, 'Could not delete that chat.'),
        });
      }
    },
    [openConversation, refreshList, store, userId]
  );

  const clearActive = useCallback(() => {
    supersedeMessages();
    activeIdRef.current = null;
    initialPickDoneRef.current = true;
    dispatch({ type: 'activeSet', id: null, messages: [], initialPickDone: true });
  }, [supersedeMessages]);

  const mergeMessages = useCallback(
    (incoming: ChatMessage[]) => {
      setMessages((current) => mergeMessagePages(current, incoming));
    },
    [setMessages]
  );

  const loadOlderMessages = useCallback(async (): Promise<number | null> => {
    const conversationId = state.activeId;
    const firstMessage = state.messages[0];

    if (
      userId === null ||
      conversationId === null ||
      firstMessage === undefined ||
      loadingOlderRef.current.has(conversationId)
    ) {
      return null;
    }

    loadingOlderRef.current.add(conversationId);

    try {
      const older = await store.listMessages(
        userId,
        conversationId,
        MESSAGE_PAGE_SIZE,
        { beforeId: firstMessage.id }
      );

      // A page for a chat that is no longer open must not leak into the new one.
      if (activeIdRef.current !== conversationId) {
        return null;
      }

      if (older.length > 0) {
        setMessages((current) => mergeMessagePages(current, older));
      }

      return older.length;
    } finally {
      loadingOlderRef.current.delete(conversationId);
    }
  }, [setMessages, state.activeId, state.messages, store, userId]);

  return {
    activeId: state.activeId,
    messages: state.messages,
    conversations: state.conversations,
    notice: state.notice,
    activeIdRef,
    setMessages,
    setNotice,
    refreshList,
    reloadMessages,
    openConversation,
    openFromParam,
    startNewChat,
    adoptConversation,
    updateConversation,
    removeConversation,
    pickInitial,
    clearActive,
    invalidate,
    loadOlderMessages,
    mergeMessages,
  };
}
