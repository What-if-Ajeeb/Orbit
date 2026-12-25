import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ChatMessage, ChatStore, Conversation } from '@/engine/chat/chat';

import {
  INVALID_CHAT_NOTICE,
  MESSAGE_PAGE_SIZE,
  conversationReducer,
  initialConversationState,
  useConversationState,
  type ConversationAction,
  type ConversationController,
  type ConversationState,
  type OpenParamOutcome,
} from './useConversationState';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function conversation(id: number, messageCount = 0, agentId = 'research'): Conversation {
  return {
    id,
    userId: 1,
    title: `Chat ${id}`,
    messageCount,
    agentId,
    channelId: null,
    createdAt: id,
    updatedAt: id,
  };
}

function chatMessage(id: number, content = `message ${id}`): ChatMessage {
  return { id, role: 'assistant', content, traces: [], artifacts: [], createdAt: id };
}

function reduce(...actions: ConversationAction[]): ConversationState {
  return actions.reduce(conversationReducer, initialConversationState);
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function fakeStore(overrides: Partial<ChatStore> = {}): ChatStore {
  return {
    listConversations: async () => [],
    getConversation: async () => null,
    createConversation: async (
      _userId: number,
      title = 'New chat',
      agentId: string | null = null
    ) => ({
      ...conversation(100),
      title,
      agentId,
    }),
    listMessages: async () => [],
    deleteConversation: async () => undefined,
    ...overrides,
  } as unknown as ChatStore;
}

function renderController(store: ChatStore, userId: number | null = 1, scopeKey = 'research') {
  const latest: { value: ConversationController | null } = { value: null };
  let renderer: ReactTestRenderer | null = null;

  function Probe() {
    latest.value = useConversationState({ store, userId, scopeKey });
    return null;
  }

  act(() => {
    renderer = create(createElement(Probe));
  });

  return {
    get controller(): ConversationController {
      if (!latest.value) {
        throw new Error('The controller has not rendered yet.');
      }
      return latest.value;
    },
    unmount() {
      act(() => renderer?.unmount());
    },
  };
}

describe('conversationReducer', () => {
  it('ignores a stale message response from conversation A after switching to B', () => {
    const state = reduce(
      { type: 'requestStarted', lane: 'messages', token: 1 },
      { type: 'activeSet', id: 1 },
      { type: 'activeSet', id: 2, messages: [] },
      { type: 'messagesLoaded', token: 1, id: 1, messages: [chatMessage(1, 'from A')] }
    );

    expect(state.activeId).toBe(2);
    expect(state.messages).toEqual([]);
  });

  it('ignores an older response for the same conversation', () => {
    const state = reduce(
      { type: 'requestStarted', lane: 'messages', token: 1 },
      { type: 'activeSet', id: 1 },
      { type: 'requestStarted', lane: 'messages', token: 2 },
      { type: 'messagesLoaded', token: 1, id: 1, messages: [chatMessage(1, 'old')] }
    );

    expect(state.messages).toEqual([]);
  });

  it('never lets a list refresh override a fresh blank chat', () => {
    const state = reduce(
      { type: 'activeSet', id: 9, messages: [], initialPickDone: true },
      { type: 'requestStarted', lane: 'list', token: 1 },
      { type: 'listLoaded', token: 1, conversations: [conversation(7, 4)] }
    );

    expect(state.activeId).toBe(9);
    expect(state.messages).toEqual([]);
    expect(state.conversations.map((item) => item.id)).toEqual([7]);
  });

  it('never touches streaming messages during a list refresh', () => {
    const streaming = [chatMessage(5, 'partial answer')];
    const state = reduce(
      { type: 'messagesSet', messages: streaming },
      { type: 'requestStarted', lane: 'list', token: 1 },
      { type: 'listLoaded', token: 1, conversations: [conversation(7, 4)] }
    );

    expect(state.messages).toBe(streaming);
  });

  it('ignores a late initial pick once another chat is open', () => {
    const state = reduce(
      { type: 'requestStarted', lane: 'messages', token: 1 },
      { type: 'activeSet', id: 9, messages: [], initialPickDone: true },
      { type: 'initialOpened', token: 1, id: 7, messages: [chatMessage(1, 'old pick')] }
    );

    expect(state.activeId).toBe(9);
    expect(state.messages).toEqual([]);
  });

  it('drops stale list responses after a newer list request', () => {
    const state = reduce(
      { type: 'requestStarted', lane: 'list', token: 1 },
      { type: 'requestStarted', lane: 'list', token: 2 },
      { type: 'listLoaded', token: 1, conversations: [conversation(7)] },
      { type: 'listLoaded', token: 2, conversations: [conversation(8)] }
    );

    expect(state.conversations.map((item) => item.id)).toEqual([8]);
  });
});

describe('useConversationState', () => {
  it('ignores a stale message response from A after switching to B', async () => {
    const first = deferred<ChatMessage[]>();
    const second = deferred<ChatMessage[]>();
    const pending = new Map<number, Deferred<ChatMessage[]>>([
      [1, first],
      [2, second],
    ]);
    const listMessages = vi.fn(async (_userId: number, id: number) => {
      const request = pending.get(id);
      if (!request) throw new Error(`unexpected conversation ${id}`);
      return request.promise;
    });
    const harness = renderController(fakeStore({ listMessages }));

    let firstCall!: Promise<boolean>;
    let secondCall!: Promise<boolean>;
    act(() => {
      firstCall = harness.controller.openConversation(1);
    });
    act(() => {
      secondCall = harness.controller.openConversation(2);
    });

    await act(async () => {
      second.resolve([chatMessage(2, 'from B')]);
      await secondCall;
    });
    await act(async () => {
      first.resolve([chatMessage(1, 'from A')]);
      await firstCall;
    });

    expect(harness.controller.activeId).toBe(2);
    expect(harness.controller.messages.map((item) => item.content)).toEqual(['from B']);
    harness.unmount();
  });

  it('keeps a fresh blank chat when the focus list refresh runs', async () => {
    const store = fakeStore({
      listConversations: async () => [conversation(7, 4)],
      listMessages: async () => [chatMessage(7, 'history')],
    });
    const harness = renderController(store);

    await act(async () => {
      await harness.controller.refreshList();
      await harness.controller.openConversation(7);
    });

    await act(async () => {
      await harness.controller.startNewChat();
    });
    expect(harness.controller.activeId).toBe(100);

    // A focus refresh returns a list that does not contain the fresh chat
    // (the history list is capped) and the initial pick runs again.
    await act(async () => {
      await harness.controller.refreshList();
      await harness.controller.pickInitial([conversation(7, 4)]);
    });

    expect(harness.controller.activeId).toBe(100);
    expect(harness.controller.messages).toEqual([]);
    harness.unmount();
  });

  it('does not touch messages while a turn is busy', async () => {
    const store = fakeStore({ listConversations: async () => [conversation(7, 2)] });
    const harness = renderController(store);

    await act(async () => {
      harness.controller.setMessages([chatMessage(99, 'streaming')]);
      await harness.controller.pickInitial([conversation(7, 2)], { isBusy: true });
    });

    expect(harness.controller.messages.map((item) => item.content)).toEqual(['streaming']);
    expect(harness.controller.activeId).toBeNull();
    harness.unmount();
  });

  it('does not reload an already open conversation', async () => {
    const listMessages = vi.fn(async () => [chatMessage(1)]);
    const harness = renderController(fakeStore({ listMessages }));

    await act(async () => {
      await harness.controller.openConversation(7);
    });
    const calls = listMessages.mock.calls.length;

    await act(async () => {
      await harness.controller.openConversation(7);
    });

    expect(listMessages.mock.calls.length).toBe(calls);
    harness.unmount();
  });

  it('falls back to the last used chat when ?c is not available', async () => {
    const listMessages = vi.fn(async (_userId: number, id: number) => [
      chatMessage(id, `chat ${id}`),
    ]);
    const store = fakeStore({
      getConversation: async () => null,
      listConversations: async () => [conversation(9), conversation(7, 3)],
      listMessages,
    });
    const harness = renderController(store);

    let outcome: OpenParamOutcome | null = null;
    await act(async () => {
      outcome = await harness.controller.openFromParam('404');
    });

    expect(outcome).toBe('fallback');
    expect(harness.controller.activeId).toBe(7);
    expect(harness.controller.messages.map((item) => item.content)).toEqual(['chat 7']);
    expect(harness.controller.notice).toBe(INVALID_CHAT_NOTICE);
    expect(listMessages).not.toHaveBeenCalledWith(1, 404, 200);
    harness.unmount();
  });

  it('rejects a ?c chat that belongs to another agent scope', async () => {
    const store = fakeStore({
      getConversation: async (_userId, id) => conversation(id, 2, 'other-agent'),
      listConversations: async () => [conversation(7, 1)],
      listMessages: async () => [chatMessage(7, 'fallback')],
    });
    const harness = renderController(store);

    let outcome: OpenParamOutcome | null = null;
    await act(async () => {
      outcome = await harness.controller.openFromParam('5');
    });

    expect(outcome).toBe('fallback');
    expect(harness.controller.activeId).toBe(7);
    expect(harness.controller.notice).toBe(INVALID_CHAT_NOTICE);
    harness.unmount();
  });

  it('ignores a ?c validation that finishes after another chat was opened', async () => {
    const validation = deferred<Conversation | null>();
    const listMessages = vi.fn(async (_userId: number, id: number) => [
      chatMessage(id, `chat ${id}`),
    ]);
    const store = fakeStore({
      getConversation: vi.fn(async () => validation.promise),
      listConversations: async () => [],
      listMessages,
    });
    const harness = renderController(store);

    let paramCall!: Promise<OpenParamOutcome>;
    act(() => {
      paramCall = harness.controller.openFromParam('5');
    });
    await act(async () => {
      await harness.controller.openConversation(7);
    });
    await act(async () => {
      validation.resolve(conversation(5, 2));
      await paramCall;
    });

    expect(harness.controller.activeId).toBe(7);
    expect(harness.controller.messages.map((item) => item.content)).toEqual(['chat 7']);
    expect(listMessages).not.toHaveBeenCalledWith(1, 5, 200);
    harness.unmount();
  });

  it('returns null for skipped older-page requests and 0 at the start', async () => {
    const listMessages = vi.fn(
      async (_userId: number, _id: number, limit = MESSAGE_PAGE_SIZE, options?: { beforeId?: number }) => {
        expect(limit).toBe(MESSAGE_PAGE_SIZE);
      return options?.beforeId === undefined ? [chatMessage(61), chatMessage(62)] : [];
    });
    const harness = renderController(fakeStore({ listMessages }));

    await act(async () => {
      await expect(harness.controller.loadOlderMessages()).resolves.toBeNull();
    });
    expect(listMessages).not.toHaveBeenCalled();

    await act(async () => {
      await harness.controller.openConversation(7);
    });
    await act(async () => {
      await expect(harness.controller.loadOlderMessages()).resolves.toBe(0);
    });
    harness.unmount();
  });

  it('does not merge an older page from a chat that was closed mid-request', async () => {
    const older = deferred<ChatMessage[]>();
    const listMessages = vi.fn(async (_userId: number, id: number, _limit?: number, options?: { beforeId?: number }) => {
      if (id === 1 && options?.beforeId !== undefined) {
        return older.promise;
      }

      if (options?.beforeId !== undefined) {
        return [];
      }

      return id === 1 ? [chatMessage(2, 'from A')] : [chatMessage(10, 'from B')];
    });
    const harness = renderController(fakeStore({ listMessages }));

    await act(async () => {
      await harness.controller.openConversation(1);
    });

    let olderCall!: Promise<number | null>;
    act(() => {
      olderCall = harness.controller.loadOlderMessages();
    });
    await act(async () => {
      await harness.controller.openConversation(2);
    });
    await act(async () => {
      older.resolve([chatMessage(1, 'stale older A')]);
      await expect(olderCall).resolves.toBeNull();
    });

    expect(harness.controller.messages.map((item) => item.content)).toEqual(['from B']);
    harness.unmount();
  });

  it('opens a validated ?c chat', async () => {
    const store = fakeStore({
      getConversation: async (_userId, id) => conversation(id, 2),
      listConversations: async () => [conversation(7, 1)],
      listMessages: async (_userId, id) => [chatMessage(id, `chat ${id}`)],
    });
    const harness = renderController(store);

    let outcome: OpenParamOutcome | null = null;
    await act(async () => {
      outcome = await harness.controller.openFromParam('5');
    });

    expect(outcome).toBe('opened');
    expect(harness.controller.activeId).toBe(5);
    expect(harness.controller.messages.map((item) => item.content)).toEqual(['chat 5']);
    expect(harness.controller.notice).toBeNull();
    harness.unmount();
  });
});
