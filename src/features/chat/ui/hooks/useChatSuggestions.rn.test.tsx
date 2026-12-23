import { renderHook } from '@testing-library/react-native';

import type { ChatMessage } from '@/engine/chat/chat';
import type { ToolExecutionEvent } from '@/engine/chat/chat-store';

import { useChatSuggestions } from './useChatSuggestions';

jest.setTimeout(30_000);

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 1,
    role: 'assistant',
    content: 'Done',
    traces: [],
    artifacts: [],
    createdAt: 1,
    ...overrides,
  };
}

function toolEvent(overrides: Partial<ToolExecutionEvent> = {}): ToolExecutionEvent {
  return {
    id: 'event-1',
    toolName: 'app_action',
    status: 'success',
    startedAt: 1,
    endedAt: 2,
    summary: 'App card ready',
    ...overrides,
  };
}

const OPTIONS = {
  failure: null,
  input: '',
  isSending: false,
  messages: [] as ChatMessage[],
  keyboardVisible: false,
  streamedText: '',
  replaceAssistantMessageId: null,
  channel: null,
  isTaskDetail: false,
  selectedProject: null,
};

async function rowsFor(overrides: Partial<typeof OPTIONS> = {}) {
  const { result } = await renderHook(() => useChatSuggestions({ ...OPTIONS, ...overrides }));
  return result.current.rows;
}

describe('useChatSuggestions action toolbars', () => {
  it('hides the message toolbar when an approval card owns the row', async () => {
    const rows = await rowsFor({
      messages: [message({ toolEvents: [toolEvent()] })],
    });

    expect(rows[0].showActions).toBe(false);
  });

  it('keeps the toolbar on a plain latest reply', async () => {
    const rows = await rowsFor({ messages: [message()] });

    expect(rows[0].showActions).toBe(true);
  });

  it('does not repeat the toolbar under a failure card that already owns Retry', async () => {
    const rows = await rowsFor({
      messages: [message({ role: 'user', content: 'Question' })],
      failure: {
        kind: 'offline',
        message: 'You are offline.',
        userMessageId: 1,
      },
    });

    expect(rows[0].failure?.message).toBe('You are offline.');
    expect(rows[0].showActions).toBe(false);
  });

  it('shows actions only on the latest user and assistant rows', async () => {
    const rows = await rowsFor({
      messages: [
        message({ id: 1, role: 'user', content: 'First' }),
        message({ id: 2, content: 'First answer' }),
        message({ id: 3, role: 'user', content: 'Second' }),
        message({ id: 4, content: 'Second answer' }),
      ],
    });

    expect(rows.map((row) => row.showActions)).toEqual([false, false, true, true]);
  });
});
