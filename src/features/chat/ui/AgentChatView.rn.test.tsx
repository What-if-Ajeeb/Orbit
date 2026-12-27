/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Keyboard, StyleSheet } from 'react-native';

import { AgentChatView } from '@/features/chat/ui/AgentChatView';
import { layout } from '@/shared/theme/theme';

jest.setTimeout(30000);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockStoredMessages: Record<string, unknown>[] = [];
const mockTabletLayout = {
  layout: {
    isTablet: false,
    width: 390,
    height: 844,
    layoutWidth: 390,
    layoutHeight: 844,
    keyboardVisible: false,
  },
};

const mockStore = {
  listConversations: jest.fn(async () => []),
  getConversation: jest.fn(async (_userId: number, conversationId: number) => ({
    id: conversationId,
    userId: 1,
    title: 'Saved chat',
    agentId: 'research',
    messageCount: 0,
    createdAt: 1,
    updatedAt: 1,
  })),
  createConversation: jest.fn(async () => ({
    id: 1,
    userId: 1,
    title: 'New chat',
    agentId: 'research',
    messageCount: 0,
    createdAt: 1,
    updatedAt: 1,
  })),
  listMessages: jest.fn(async () => []),
  conversationUsage: jest.fn(async () => ({ messages: 0, bytes: 0 })),
  addMessage: jest.fn(async () => ({})),
  updateMessage: jest.fn(async () => null),
  setMessageFeedback: jest.fn(async () => null),
  renameConversation: jest.fn(async (_userId: number, conversationId: number, title: string) => ({
    id: conversationId,
    userId: 1,
    title,
    agentId: 'research',
    messageCount: 0,
    createdAt: 1,
    updatedAt: 1,
  })),
  deleteConversation: jest.fn(async () => undefined),
};

const mockRouter = {
  navigate: jest.fn(),
  push: jest.fn(),
};

const mockSaveConversationAsChannel = jest.fn(async () => ({ id: 'ch_saved' }));

const mockSearchParams: Record<string, string> = {};

const mockChatPreferences = {
  setWebSearchPreference: jest.fn(async (_db: unknown, _userId: number, _agentId: string, enabled: boolean) => ({
    provider: 'ollama' as const,
    mode: 'local' as const,
    baseUrl: 'http://127.0.0.1:11434',
    model: 'local-model',
    apiKey: '',
    webSearch: enabled,
  })),
};

const mockProjectScopes = {
  listChatProjectScopes: jest.fn(async () => [
    { id: 'orbit-workspace', label: 'Orbit workspace', source: 'workspace' as const },
    { id: 'workflow-2', label: 'Workflow: Draft', source: 'workflow' as const },
  ]),
};

const mockAgent = {
  runAgent: jest.fn(async () => ({
    reply: 'Done',
    traces: [],
    artifacts: [],
    toolEvents: [],
    mode: 'ai' as const,
  })),
};

const mockBottomSheetProps: Record<string, unknown> = {};
const mockChatBubbleProps: Record<string, unknown>[] = [];
const mockSessionStore = new Map<string, string>();
const mockClipboard = {
  setStringAsync: jest.fn(async () => true),
};
const mockAnnounce = jest.fn();
const mockBuddyStore = {
  getActiveBuddy: jest.fn(async () => null as any),
};
const mockDb = {
  getFirstAsync: jest.fn(async () => null),
  getAllAsync: jest.fn(async () => []),
  runAsync: jest.fn(async () => ({ changes: 0, lastInsertRowId: 0 })),
};

const mockAttachments = {
  pickImages: jest.fn(async () => [
    {
      id: 'att_1',
      name: 'photo.jpg',
      kind: 'image' as const,
      mimeType: 'image/jpeg',
      uri: 'file:///photo.jpg',
      size: 10,
      data: 'abc123',
    },
  ]),
  pickCamera: jest.fn(async () => []),
  pickDocuments: jest.fn(async () => []),
};

jest.mock('@expo/ui', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');

  return {
    BottomSheet: (props: any) => {
      // The conversation switcher stays mounted while closed; only the add
      // sheet's props are asserted in this suite.
      if (props.testID === 'add-to-chat-sheet') {
        Object.assign(mockBottomSheetProps, props);
      }

      return props.isPresented
        ? ReactModule.createElement(View, { testID: props.testID }, props.children)
        : null;
    },
    RNHostView: ({ children }: any) => ReactModule.createElement(View, null, children),
  };
});

jest.mock('@/engine/chat/chat-preferences', () => ({
  setWebSearchPreference: (
    ...args: Parameters<typeof mockChatPreferences.setWebSearchPreference>
  ) => mockChatPreferences.setWebSearchPreference(...args),
}));

jest.mock('@/engine/chat/project-scopes', () => ({
  listChatProjectScopes: () => mockProjectScopes.listChatProjectScopes(),
  WORKSPACE_PROJECT_ID: 'orbit-workspace',
  WORKSPACE_PROJECT_LABEL: 'Orbit workspace',
  WORKSPACE_PROJECT_SCOPE: {
    id: 'orbit-workspace',
    label: 'Orbit workspace',
    source: 'workspace',
  },
}));

jest.mock('@/platform/voice/voice-input', () => ({
  useVoiceInput: () => ({
    available: true,
    listening: false,
    error: null,
    start: jest.fn(async () => undefined),
    stop: jest.fn(),
    cancel: jest.fn(),
  }),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(require('react-native').View, null, null),
    glyphMap: {},
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#000',
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f00',
    accentSoft: '#400',
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
  };

  const glass = { border: '#333', fill: '#111' };

  return {
    useAppTheme: () => ({ colors, glass, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors; glass: typeof glass }) => unknown) =>
      factory({ colors, glass }),
  };
});

jest.mock('@/platform/storage/session-storage', () => ({
  getSessionValue: jest.fn(async (key: string) => mockSessionStore.get(key) ?? null),
  setSessionValue: jest.fn(async (key: string, value: string) => {
    mockSessionStore.set(key, value);
  }),
  removeSessionValue: jest.fn(async (key: string) => {
    mockSessionStore.delete(key);
  }),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: (...args: unknown[]) => mockClipboard.setStringAsync(...args),
}));

jest.mock('@/platform/observability/announcements', () => ({
  announce: (message: string) => mockAnnounce(message),
}));

jest.mock('@/engine/buddy/store', () => ({
  ...jest.requireActual('@/engine/buddy/store'),
  getActiveBuddy: (...args: unknown[]) => (mockBuddyStore.getActiveBuddy as any)(...args),
}));
jest.mock('@/engine/ai/buddy-chat', () => ({
  requestBuddyCompletion: jest.fn(async () => ({
    text: 'Kiko thinks the plan is solid.',
    source: 'ai',
    offline: false,
  })),
}));
jest.mock('@/engine/buddy/chat-settings', () => ({
  loadBuddyChatContextEnabled: jest.fn(async () => true),
}));
jest.mock('@/features/buddy/state/reactions-context', () => ({
  useBuddyReactions: () => ({
    reaction: null,
    recent: [],
    events: [],
    mode: 'full',
    setReactionMode: jest.fn(async (mode: string) => mode as never),
    dismiss: jest.fn(),
  }),
}));
jest.mock('@/features/buddy/ui/BuddyAvatar', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  return {
    BuddyAvatar: () => ReactModule.createElement(View, { testID: 'buddy-reply-sprite' }),
  };
});

const mockSession = { user: { id: 1, name: 'Tester' } };
jest.mock('@/platform/auth/context', () => ({
  useSession: () => mockSession,
}));

jest.mock('@/features/channels', () => ({
  ...jest.requireActual('@/features/channels'),
  useChannelDigests: () => ({}),
  useChannels: () => ({
    channels: [],
    markChannelRead: jest.fn(async () => undefined),
    saveConversationAsChannel: (...args: unknown[]) =>
      (mockSaveConversationAsChannel as (...a: unknown[]) => unknown)(...args),
  }),
}));

jest.mock('@/features/navigation', () => ({
  ...jest.requireActual('@/features/navigation'),
  useScope: () => ({
    scope: { kind: 'everything' },
    setScope: jest.fn(),
    label: 'Everything',
    options: [],
    notice: null,
  }),
}));

jest.mock('@/shared/shell/sidebar-context', () => ({
  useSidebar: () => ({ open: jest.fn() }),
}));

jest.mock('@/platform/layout/tablet-layout-context', () => ({
  useTabletLayout: () => mockTabletLayout,
}));

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => mockDb,
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockSearchParams,
  useRouter: () => mockRouter,
  useFocusEffect: (callback: () => unknown) => {
    require('react').useEffect(callback, []);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/engine/chat/chat', () => ({
  getChatStore: () => mockStore,
}));

jest.mock('@/engine/agent-runtime/task-manager', () => ({
  listAgentTasks: jest.fn(async () => []),
  listAgentTaskAttemptTaskIds: jest.fn(async () => new Set()),
}));

jest.mock('@/engine/ai/settings', () => ({
  loadAiSettings: async () => ({ provider: 'ollama', model: 'local', mode: 'local' }),
  isAiConfigured: () => true,
}));

jest.mock('@/engine/ai/agent', () => ({
  runAgent: (...args: unknown[]) => mockAgent.runAgent(...args),
}));

jest.mock('@/engine/permissions/index', () => ({
  permissionManager: {
    getActivity: jest.fn(async () => []),
    getActivityForAgent: jest.fn(async () => []),
    getState: jest.fn(() => ({ stoppedAgents: [] })),
    subscribe: jest.fn(() => jest.fn()),
    stopAgent: jest.fn(async () => ({
      stopRequested: [],
      uncancellable: [],
      revokedGrants: 0,
      cancelledRequests: 0,
    })),
    resumeAgent: jest.fn(async () => ({ ok: true })),
  },
}));

jest.mock('@/engine/chat/chat-attachments', () => ({
  MAX_ATTACHMENTS: 4,
  mergeAttachments: (current: Record<string, unknown>[], incoming: Record<string, unknown>[]) =>
    [...current, ...incoming].slice(0, 4),
  pickCamera: () => mockAttachments.pickCamera(),
  pickImages: () => mockAttachments.pickImages(),
  pickDocuments: () => mockAttachments.pickDocuments(),
  toChatAttachments: (items: Record<string, unknown>[]) =>
    items.map(({ data: _data, ...meta }) => meta),
  toLlmAttachments: (items: Record<string, unknown>[]) =>
    items.map((item) => ({
      name: item.name as string,
      kind: item.kind as 'image' | 'document',
      mimeType: item.mimeType as string,
      data: item.data as string,
    })),
}));

jest.mock('@/features/chat/ui/ChatBubble', () => ({
  ChatBubble: (props: { message: { content: string } }) => {
    mockChatBubbleProps.push(props);

    return require('react').createElement(
      require('react-native').Text,
      null,
      props.message.content
    );
  },
}));

jest.mock('@/features/chat/ui/ChatHistoryPanel', () => ({
  ChatHistoryPanel: () => null,
}));

const AGENT = {
  id: 'research',
  name: 'Research Agent',
  role: 'specialist' as const,
  description: 'Finds and summarizes information.',
  icon: 'search',
};

const ACTIVE_BUDDY = {
  id: 5,
  userId: 1,
  speciesId: 'fox',
  nickname: 'Kiko',
  currentFormId: 'fox_base',
  level: 2,
  xp: 0,
  bond: 0,
  isActive: true,
  mood: 'happy',
  unlockedForms: ['fox_base'],
  createdAt: 1,
  updatedAt: 1,
  lastInteractedAt: null,
} as any;

function seedConversation(messages: Record<string, unknown>[]) {
  mockStoredMessages.length = 0;
  mockStoredMessages.push(...messages);
  mockStore.listConversations.mockResolvedValue([
    {
      id: 7,
      userId: 1,
      title: 'Saved chat',
      agentId: 'research',
      messageCount: messages.length,
      createdAt: 1,
      updatedAt: 1,
    },
  ]);
  mockStore.listMessages.mockResolvedValue(mockStoredMessages.slice());
}

describe('AgentChatView', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBuddyStore.getActiveBuddy.mockResolvedValue(null);
    const buddyCompletion = require('@/engine/ai/buddy-chat').requestBuddyCompletion as jest.Mock;
    buddyCompletion.mockResolvedValue({
      text: 'Kiko thinks the plan is solid.',
      source: 'ai',
      offline: false,
    });
    const loadContext = require('@/engine/buddy/chat-settings').loadBuddyChatContextEnabled as jest.Mock;
    loadContext.mockResolvedValue(true);
    mockSessionStore.clear();
    for (const key of Object.keys(mockSearchParams)) {
      delete mockSearchParams[key];
    }
    mockChatBubbleProps.length = 0;
    for (const key of Object.keys(mockBottomSheetProps)) {
      delete mockBottomSheetProps[key];
    }
    mockProjectScopes.listChatProjectScopes.mockResolvedValue([
      { id: 'orbit-workspace', label: 'Orbit workspace', source: 'workspace' },
      { id: 'workflow-2', label: 'Workflow: Draft', source: 'workflow' },
    ]);
    mockChatPreferences.setWebSearchPreference.mockImplementation(
      async (_db: unknown, _userId: number, _agentId: string, enabled: boolean) => ({
        provider: 'ollama' as const,
        mode: 'local' as const,
        baseUrl: 'http://127.0.0.1:11434',
        model: 'local-model',
        apiKey: '',
        webSearch: enabled,
      })
    );
    mockTabletLayout.layout.isTablet = false;
    mockStoredMessages.length = 0;
    mockStore.listConversations.mockResolvedValue([]);
    mockStore.getConversation.mockImplementation(
      async (_userId: number, conversationId: number) => ({
        id: conversationId,
        userId: 1,
        title: 'Saved chat',
        agentId: 'research',
        messageCount: 0,
        createdAt: 1,
        updatedAt: 1,
      })
    );
    mockStore.listMessages.mockImplementation(async () => mockStoredMessages.slice());
    mockStore.addMessage.mockImplementation(
      async (
        _userId: number,
        _conversationId: number,
        role: string,
        content: string,
        traces: unknown[] = [],
        artifacts: unknown[] = [],
        meta: Record<string, unknown> = {}
      ) => {
        const id = mockStoredMessages.length + 1;
        mockStoredMessages.push({
          id,
          role,
          content,
          traces,
          artifacts,
          createdAt: 1,
          ...meta,
        });
        return { id };
      }
    );
    mockStore.updateMessage.mockImplementation(
      async (
        _userId: number,
        _conversationId: number,
        id: number,
        content: string,
        traces: unknown[] = [],
        artifacts: unknown[] = [],
        meta: Record<string, unknown> = {}
      ) => {
        const row = mockStoredMessages.find((item) => item.id === id);

        if (!row) {
          return null;
        }

        Object.assign(row, { content, traces, artifacts, ...meta });
        return { id };
      }
    );
    mockStore.setMessageFeedback.mockImplementation(
      async (
        _userId: number,
        _conversationId: number,
        id: number,
        feedback: 'like' | 'dislike' | null
      ) => {
        const row = mockStoredMessages.find((item) => item.id === id);

        if (!row || row.role !== 'assistant') {
          return null;
        }

        if (feedback) {
          row.feedback = feedback;
        } else {
          delete row.feedback;
        }

        return { ...row };
      }
    );
    mockTabletLayout.layout.width = 390;
    mockTabletLayout.layout.height = 844;
    mockTabletLayout.layout.layoutWidth = 390;
    mockTabletLayout.layout.layoutHeight = 844;
    mockTabletLayout.layout.keyboardVisible = false;
    mockAgent.runAgent.mockResolvedValue({
      reply: 'Done',
      traces: [],
      artifacts: [],
      toolEvents: [],
      mode: 'ai',
    });
  });

  it('shows an agent-specific empty state and starts with voice', async () => {
    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByText('Chat with Research Agent')).toBeTruthy());
    expect(view.queryByLabelText('Send message')).toBeNull();
    expect(view.getByLabelText('Voice mode')).toBeTruthy();
  });

  it('streams text and persists the assistant reply with the agent id', async () => {
    mockAgent.runAgent.mockImplementation(async (input: any) => {
      input.onTextDelta('Hel');
      input.onTextDelta('lo');
      return { reply: 'Hello', traces: [], artifacts: [], toolEvents: [], mode: 'ai' };
    });

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Summarize this');
    });
    await waitFor(() =>
      expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false)
    );
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(view.getByText('Hello')).toBeTruthy());

    expect(mockStore.addMessage).toHaveBeenCalledWith(
      1,
      1,
      'assistant',
      'Hello',
      [],
      [],
      expect.objectContaining({ agentId: 'research' })
    );
  });

  it('answers an ask-by-name Buddy in-thread without calling the agent', async () => {
    mockBuddyStore.getActiveBuddy.mockResolvedValue({
      id: 5,
      userId: 1,
      speciesId: 'fox',
      nickname: 'Kiko',
      currentFormId: 'fox_base',
      level: 2,
      xp: 0,
      bond: 0,
      isActive: true,
      mood: 'happy',
      unlockedForms: ['fox_base'],
      createdAt: 1,
      updatedAt: 1,
      lastInteractedAt: null,
    } as any);

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Kiko, what do you think?');
    });
    await waitFor(() =>
      expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false)
    );
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    const buddyCompletion = require('@/engine/ai/buddy-chat').requestBuddyCompletion as jest.Mock;
    expect(mockBuddyStore.getActiveBuddy).toHaveBeenCalled();
    await waitFor(() => expect(buddyCompletion).toHaveBeenCalledTimes(1));
    expect(mockAgent.runAgent).not.toHaveBeenCalled();
    await waitFor(() => expect(view.getByText('Kiko thinks the plan is solid.')).toBeTruthy());

    expect(mockStore.addMessage).toHaveBeenCalledWith(
      1,
      1,
      'user',
      'Kiko, what do you think?',
      [],
      [],
      expect.objectContaining({ buddy: expect.objectContaining({ source: 'user', asked: true }) })
    );
    expect(mockStore.addMessage).toHaveBeenCalledWith(
      1,
      1,
      'assistant',
      'Kiko thinks the plan is solid.',
      [],
      [],
      expect.objectContaining({ buddy: expect.objectContaining({ source: 'ai', offline: false }) })
    );
    expect(mockAnnounce).toHaveBeenCalledTimes(1);
    expect(mockAnnounce).toHaveBeenCalledWith(expect.stringContaining('Kiko replied:'));
    expect(view.getByTestId('buddy-reply-header')).toBeTruthy();
    expect(view.getByTestId('buddy-reply-sprite')).toBeTruthy();
    expect(view.getByText('AI reply')).toBeTruthy();
  });

  it('runs the main turn for a non-vocative Buddy mention and adds the watcher note', async () => {
    mockBuddyStore.getActiveBuddy.mockResolvedValue(ACTIVE_BUDDY);
    seedConversation([]);

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    mockAgent.runAgent.mockClear();
    const buddyCompletion = require('@/engine/ai/buddy-chat').requestBuddyCompletion as jest.Mock;
    buddyCompletion.mockClear();

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Please check what Kiko said');
    });
    await waitFor(() =>
      expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false)
    );
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    const input = mockAgent.runAgent.mock.calls[0][0] as { pluginContextNotes: string[] };
    expect(input.pluginContextNotes.join('\n')).toContain('do not impersonate');
    expect(input.pluginContextNotes.join('\n')).toContain('Kiko');
    expect(buddyCompletion).not.toHaveBeenCalled();
  });

  it('keeps the Buddy overlay outside the composer flow even when chat mode is off', async () => {
    seedConversation([]);
    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    const overlay = view.getByTestId('buddy-reaction-overlay');
    expect(overlay).toBeTruthy();
    expect(view.queryByTestId('docked-buddy-companion')).toBeNull();
  });

  it('opens Buddy mode in chat with #buddy-on, switches panels, and hides with #buddy-off', async () => {
    mockBuddyStore.getActiveBuddy.mockResolvedValue(ACTIVE_BUDDY);
    seedConversation([]);

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    mockAgent.runAgent.mockClear();
    mockStore.addMessage.mockClear();
    mockAnnounce.mockClear();

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '#buddy-on');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(view.getByTestId('buddy-chat-surface')).toBeTruthy());
    expect(view.getByTestId('buddy-chat-panel-home')).toBeTruthy();
    expect(mockAgent.runAgent).not.toHaveBeenCalled();
    expect(mockStore.addMessage).not.toHaveBeenCalled();
    expect(mockAnnounce).toHaveBeenCalledWith('Kiko is in chat.');

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '#buddy-profile');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });
    await waitFor(() => expect(view.getByTestId('buddy-chat-panel-profile')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '#buddy-off');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });
    await waitFor(() => expect(view.queryByTestId('buddy-chat-surface')).toBeNull());
    expect(mockAnnounce).toHaveBeenCalledWith('Buddy mode is off.');
  });

  it('opens every inline Buddy panel from its hashtag keyword', async () => {
    mockBuddyStore.getActiveBuddy.mockResolvedValue(ACTIVE_BUDDY);
    seedConversation([]);

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    const panels: [string, string][] = [
      ['#buddy-on', 'buddy-chat-panel-home'],
      ['#buddy-profile', 'buddy-chat-panel-profile'],
      ['#buddy-collection', 'buddy-chat-panel-collection'],
      ['#buddy-customize', 'buddy-chat-panel-customize'],
      ['#buddy-evolve', 'buddy-chat-panel-evolve'],
      ['#buddy-progress', 'buddy-chat-panel-progress'],
      ['#buddy-reactions', 'buddy-chat-panel-reactions'],
      ['#buddy-tree', 'buddy-chat-panel-tree'],
    ];

    for (const [keyword, testID] of panels) {
      await act(async () => {
        fireEvent.changeText(view.getByLabelText('Message'), keyword);
      });
      await act(async () => {
        fireEvent.press(view.getByLabelText('Send message'));
      });
      await waitFor(() => expect(view.getByTestId(testID)).toBeTruthy());
    }

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '#buddy-off');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });
    await waitFor(() => expect(view.queryByTestId('buddy-chat-surface')).toBeNull());
  });

  it('shows hashtag Buddy keyword hints in the composer', async () => {
    seedConversation([]);
    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '#buddy-o');
    });

    expect(view.getByLabelText('#buddy-on: Show Buddy in chat')).toBeTruthy();
    expect(view.getByLabelText('#buddy-off: Hide Buddy in chat')).toBeTruthy();
    expect(view.queryByLabelText('#buddy-pet: Pet Buddy')).toBeNull();
  });

  it('handles /buddy pet locally without calling the agent or storing chat', async () => {
    mockBuddyStore.getActiveBuddy.mockResolvedValue(ACTIVE_BUDDY);
    seedConversation([]);

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    mockAgent.runAgent.mockClear();
    mockStore.addMessage.mockClear();
    mockAnnounce.mockClear();

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '/buddy pet');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() =>
      expect(mockAnnounce).toHaveBeenCalledWith('Kiko loved that. Hearts are local only.')
    );
    expect(mockAgent.runAgent).not.toHaveBeenCalled();
    expect(mockStore.addMessage).not.toHaveBeenCalled();
    expect(require('@/engine/ai/buddy-chat').requestBuddyCompletion).not.toHaveBeenCalled();
  });

  it('handles /buddy mute locally without sending a chat message', async () => {
    seedConversation([]);

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    mockAgent.runAgent.mockClear();
    mockStore.addMessage.mockClear();
    mockAnnounce.mockClear();

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '/buddy mute');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() =>
      expect(mockAnnounce).toHaveBeenCalledWith('Buddy is muted. Reactions use no AI.')
    );
    expect(mockAgent.runAgent).not.toHaveBeenCalled();
    expect(mockStore.addMessage).not.toHaveBeenCalled();
  });

  it('handles /buddy soul with one explicit AI call and no chat storage', async () => {
    mockBuddyStore.getActiveBuddy.mockResolvedValue(ACTIVE_BUDDY);
    seedConversation([]);

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    mockAgent.runAgent.mockClear();
    mockStore.addMessage.mockClear();
    mockAnnounce.mockClear();
    const buddyCompletion = require('@/engine/ai/buddy-chat').requestBuddyCompletion as jest.Mock;
    buddyCompletion.mockClear();

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), '/buddy soul');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(buddyCompletion).toHaveBeenCalledTimes(1));
    expect(buddyCompletion).toHaveBeenCalledWith(
      expect.objectContaining({ includeChatContext: false, contextEvents: [] })
    );
    await waitFor(() =>
      expect(mockAnnounce).toHaveBeenCalledWith('Kiko has a new AI soul.')
    );
    expect(mockAgent.runAgent).not.toHaveBeenCalled();
    expect(mockStore.addMessage).not.toHaveBeenCalled();
    expect(view.getByTestId('buddy-soul-ai-badge')).toBeTruthy();
  });

  it('keeps Buddy rows visible but out of the agent prompt', async () => {
    seedConversation([
      {
        id: 1,
        role: 'user',
        content: 'Kiko, what do you think?',
        traces: [],
        artifacts: [],
        createdAt: 1,
        buddy: { source: 'user', asked: true },
      },
      {
        id: 2,
        role: 'assistant',
        content: 'Buddy says hello',
        traces: [],
        artifacts: [],
        createdAt: 2,
        buddy: { source: 'ai', offline: false },
      },
    ]);
    mockStore.listMessages.mockImplementation(async () => mockStoredMessages.slice());

    const view = await render(<AgentChatView agent={AGENT} />);
    await waitFor(() => expect(view.getByText('Buddy says hello')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Now summarize the chat');
    });
    await waitFor(() =>
      expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false)
    );
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    const history = mockAgent.runAgent.mock.calls[0]![0].history as { content: string }[];
    expect(history.map((item) => item.content)).not.toContain('Kiko, what do you think?');
    expect(history.map((item) => item.content)).not.toContain('Buddy says hello');
    expect(history[history.length - 1]?.content).toBe('Now summarize the chat');
  });

  it('offers retry after a failed turn and reuses the original prompt', async () => {
    mockAgent.runAgent
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({
        reply: 'Recovered',
        traces: [],
        artifacts: [],
        toolEvents: [],
        mode: 'ai',
      });

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Try again');
    });
    await waitFor(() =>
      expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false)
    );
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() =>
      expect(view.getByText("You're offline or the connection dropped. Check your connection and try again.")).toBeTruthy()
    );
    expect(view.queryByText('Network unavailable')).toBeNull();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Retry failed message'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(view.getByText('Recovered')).toBeTruthy());
    expect(
      mockStore.addMessage.mock.calls.filter((call) => call[2] === 'user')
    ).toHaveLength(1);
  });

  it('turns a picked image into an attachment sent with the next turn', async () => {
    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await waitFor(() => expect(view.getByLabelText('Add')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Add'));
    });
    await waitFor(() => expect(view.getByLabelText('Photos')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Photos'));
    });

    await waitFor(() => expect(view.getByText('photo.jpg')).toBeTruthy());
    await waitFor(() =>
      expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false)
    );
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));

    const input = mockAgent.runAgent.mock.calls[0][0] as {
      history: { content: string; attachments?: { data: string }[] }[];
    };
    const latest = input.history[input.history.length - 1];
    expect(latest?.attachments?.[0]?.data).toBe('abc123');
    expect(latest?.content).toBe('[Attached image: photo.jpg]');
  });

  it('sends a prepared message from the hardware keyboard', async () => {
    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Send with keyboard');
    });
    await waitFor(() =>
      expect(view.getByLabelText('Send message').props.accessibilityState.disabled).toBe(false)
    );

    await act(async () => {
      fireEvent(view.getByLabelText('Message'), 'submitEditing');
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    expect(view.getByLabelText('Add')).toBeTruthy();
    expect(view.getByLabelText(/^(Voice mode|Stop Orbit)$/)).toBeTruthy();
  });

  it('caps the chat column on tablets while keeping the composer accessible', async () => {
    mockTabletLayout.layout.isTablet = true;

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());

    const hasWideStyle = (node: unknown): boolean => {
      if (!node || typeof node !== 'object') {
        return false;
      }

      const element = node as {
        props?: { contentContainerStyle?: unknown };
        children?: unknown;
      };
      const value = element.props?.contentContainerStyle;
      const styles = Array.isArray(value) ? value : [value];

      if (
        styles.some(
          (style) =>
            style !== null &&
            typeof style === 'object' &&
            'maxWidth' in style &&
            style.maxWidth === layout.contentMaxWidth
        )
      ) {
        return true;
      }

      return Array.isArray(element.children) && element.children.some(hasWideStyle);
    };

    expect(hasWideStyle(view.toJSON())).toBe(true);
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    expect(view.getByLabelText('Chat history')).toBeTruthy();
  });

  it('opens the add sheet from the composer and closes it with the X control', async () => {
    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add'));
    });

    await waitFor(() => expect(view.getByLabelText('Camera')).toBeTruthy());
    expect(view.getByLabelText('Photos')).toBeTruthy();
    expect(view.getByLabelText('Files')).toBeTruthy();
    expect(view.getByLabelText('Connectors')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Close add to chat'));
    });

    expect(view.queryByLabelText('Camera')).toBeNull();
  });

  it('uses native sheet dismissal for back press, backdrop tap and downward swipe', async () => {
    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add'));
    });

    await waitFor(() => expect(view.getByLabelText('Camera')).toBeTruthy());
    expect(mockBottomSheetProps.shouldDismissOnBackPress).toBe(true);
    expect(mockBottomSheetProps.shouldDismissOnClickOutside).toBe(true);
    expect(mockBottomSheetProps.snapPoints).toEqual(['half', 'full']);
    expect(mockBottomSheetProps.showDragIndicator).toBe(true);

    await act(async () => {
      (mockBottomSheetProps.onDismiss as () => void)();
    });

    expect(view.queryByLabelText('Camera')).toBeNull();
  });

  it('attaches a camera photo from the add sheet', async () => {
    mockAttachments.pickCamera.mockResolvedValueOnce([
      {
        id: 'att_camera',
        name: 'camera.jpg',
        kind: 'image',
        mimeType: 'image/jpeg',
        uri: 'file:///camera.jpg',
        size: 12,
        data: 'camera123',
      },
    ]);

    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add'));
    });
    await waitFor(() => expect(view.getByLabelText('Camera')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByLabelText('Camera'));
    });

    await waitFor(() => expect(view.getByText('camera.jpg')).toBeTruthy());
    expect(mockAttachments.pickCamera).toHaveBeenCalledTimes(1);
    expect(view.queryByLabelText('Camera')).toBeNull();
  });

  it('persists the Web Search toggle through the chat preference helper', async () => {
    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add'));
    });
    await waitFor(() => expect(view.getByLabelText('Web Search')).toBeTruthy());

    expect(view.getByLabelText('Web Search').props.value).toBe(true);

    await act(async () => {
      fireEvent(view.getByLabelText('Web Search'), 'valueChange', false);
    });

    await waitFor(() =>
      expect(mockChatPreferences.setWebSearchPreference).toHaveBeenCalledWith(
        expect.anything(),
        1,
        'research',
        false
      )
    );
    await waitFor(() => expect(view.getByLabelText('Web Search').props.value).toBe(false));
  });

  it('passes a selected project scope into the agent turn', async () => {
    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add'));
    });
    await waitFor(() => expect(view.getByLabelText('Add to project')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add to project'));
    });
    await waitFor(() => expect(view.getByLabelText('Select Workflow: Draft')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByLabelText('Select Workflow: Draft'));
    });

    await act(async () => {
      fireEvent.press(view.getByLabelText('Close add to chat'));
    });

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Use this workflow');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    const input = mockAgent.runAgent.mock.calls[0][0] as {
      projectId: string;
      projectLabel: string;
    };
    expect(input.projectId).toBe('workflow-2');
    expect(input.projectLabel).toBe('Workflow: Draft');
  });

  it('opens the existing connectors screen from the sheet', async () => {
    const view = await render(<AgentChatView agent={AGENT} showAddMenu />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add'));
    });
    await waitFor(() => expect(view.getByLabelText('Connectors')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByLabelText('Connectors'));
    });

    expect(mockRouter.navigate).toHaveBeenCalledWith('/connections');
  });

  it('locks task detail to its conversation and renders structured output', async () => {
    mockStore.listMessages.mockResolvedValue([
      {
        id: 1,
        role: 'assistant',
        content: 'Report ready',
        traces: ['Checked sources'],
        artifacts: [],
        createdAt: 1,
      },
    ]);

    const task = {
      id: 'task-1',
      status: 'needs_review',
      title: 'Draft Q3 report',
    };

    const view = await render(
      <AgentChatView
        agent={AGENT}
        detail={{
          title: 'Draft Q3 report',
          status: 'Ready for review',
          conversationId: 7,
          task: task as never,
        }}
      />
    );

    await waitFor(() => expect(view.getByText('Draft Q3 report')).toBeTruthy());

    expect(view.getByLabelText('Message')).toBeTruthy();
    expect(view.getByLabelText('Back to tasks')).toBeTruthy();
    expect(view.getByLabelText('Task options')).toBeTruthy();
    expect(mockStore.listMessages).toHaveBeenCalledWith(1, 7, 60);
    expect(mockChatBubbleProps.length).toBeGreaterThan(0);
    expect(mockChatBubbleProps.every((props) => props.structured === true)).toBe(true);
  });

  it('keeps streamed text as an interrupted reply when a turn fails', async () => {
    mockAgent.runAgent.mockImplementation(async (input: any) => {
      input.onTextDelta('Partial answer');
      throw new Error('SQLite: database is locked');
    });

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Keep this');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() =>
      expect(view.getByText("Couldn't save this message. Try again.")).toBeTruthy()
    );
    expect(view.queryByText('SQLite: database is locked')).toBeNull();

    const assistantCalls = mockStore.addMessage.mock.calls.filter((call) => call[2] === 'assistant');
    expect(
      assistantCalls.some(
        (call) => call[3] === 'Partial answer' && (call[6] as { interrupted?: boolean })?.interrupted
      )
    ).toBe(true);
  });

  it('shows a provider failure instead of saving the unavailable fallback text', async () => {
    mockAgent.runAgent.mockResolvedValue({
      reply: 'The AI provider did not answer. I can still help with local tasks.',
      traces: [],
      artifacts: [],
      toolEvents: [],
      mode: 'local',
      providerFallback: { used: true, kind: 'unavailable' },
    });

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Hello Orbit');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() =>
      expect(view.getByText(/AI could not be reached/)).toBeTruthy()
    );
    expect(
      view.queryByText('The AI provider did not answer. I can still help with local tasks.')
    ).toBeNull();

    const assistantCalls = mockStore.addMessage.mock.calls.filter((call) => call[2] === 'assistant');
    expect(assistantCalls).toHaveLength(0);
  });

  it('keeps partial output when stopped without adding another user message', async () => {
    const alertSpy = jest
      .spyOn(require('react-native').Alert, 'alert')
      .mockImplementation(() => undefined);

    mockAgent.runAgent.mockImplementation(
      (input: any) =>
        new Promise((_resolve, reject) => {
          input.onTextDelta('Half answer');
          input.signal.addEventListener('abort', () => reject(new Error('AI request cancelled.')));
        })
    );

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Stop me');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(view.getByLabelText('Stop Orbit')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Stop Orbit'));
    });

    await waitFor(() =>
      expect(
        mockStore.addMessage.mock.calls.some(
          (call) =>
            call[2] === 'assistant' &&
            call[3] === 'Half answer' &&
            (call[6] as { interrupted?: boolean })?.interrupted
        )
      ).toBe(true)
    );
    expect(mockStore.addMessage.mock.calls.filter((call) => call[2] === 'user')).toHaveLength(1);
    alertSpy.mockRestore();
  });

  it('replaces the interrupted row when a retried turn is stopped again', async () => {
    const alertSpy = jest
      .spyOn(require('react-native').Alert, 'alert')
      .mockImplementation(() => undefined);
    let calls = 0;

    mockAgent.runAgent.mockImplementation((input: any) => {
      calls += 1;

      if (calls === 1) {
        input.onTextDelta('First partial');
        return Promise.reject(new Error('SQLite: database is locked'));
      }

      return new Promise((_resolve, reject) => {
        input.onTextDelta('Second partial');
        input.signal.addEventListener('abort', () => reject(new Error('AI request cancelled.')));
      });
    });

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Try twice');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() =>
      expect(view.getByText("Couldn't save this message. Try again.")).toBeTruthy()
    );
    expect(
      mockStoredMessages.filter(
        (message) => message.role === 'assistant' && message.content === 'First partial'
      )
    ).toHaveLength(1);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Retry failed message'));
    });

    await waitFor(() => expect(view.getByLabelText('Stop Orbit')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Stop Orbit'));
    });

    await waitFor(() =>
      expect(
        mockStoredMessages.filter((message) => message.role === 'assistant')
      ).toHaveLength(1)
    );
    expect(
      mockStoredMessages.find((message) => message.role === 'assistant')?.content
    ).toBe('Second partial');
    alertSpy.mockRestore();
  });

  it('keeps the provider out of the composer and opens model settings from chat options', async () => {
    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    expect(view.queryByLabelText('Ollama · local. Open settings')).toBeNull();
    expect(view.getByText('Main thread · Research Agent')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('AI model'));
    });

    expect(mockRouter.navigate).toHaveBeenCalledWith('/settings/models');
  });

  it('keeps the composer editable while a turn streams', async () => {
    let finish!: (result: unknown) => void;

    mockAgent.runAgent.mockImplementation(
      (input: any) =>
        new Promise((resolve) => {
          input.onTextDelta('Streaming');
          finish = resolve;
        })
    );

    const view = await render(<AgentChatView agent={AGENT} />);

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Stream this');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(view.getByLabelText('Stop Orbit')).toBeTruthy());
    expect(view.getByLabelText('Message').props.editable).not.toBe(false);

    await act(async () => {
      finish({ reply: 'Done', traces: [], artifacts: [], toolEvents: [], mode: 'ai' });
    });
  });

  it('shows a counter near the 20,000 character limit', async () => {
    const view = await render(<AgentChatView agent={AGENT} />);

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'x'.repeat(18_000));
    });

    await waitFor(() => expect(view.getByText('18,000 / 20,000')).toBeTruthy());
    expect(view.getByLabelText('Message').props.maxLength).toBe(20_000);
  });

  it('treats a soft keyboard Enter as a newline instead of sending', async () => {
    const view = await render(<AgentChatView agent={AGENT} />);

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Keep typing');
    });
    await act(async () => {
      fireEvent(view.getByLabelText('Message'), 'keyPress', {
        nativeEvent: { key: 'Enter' },
      });
    });
    await act(async () => {
      fireEvent(view.getByLabelText('Message'), 'submitEditing');
    });

    expect(mockAgent.runAgent).not.toHaveBeenCalled();
  });

  it('restores and saves drafts per conversation', async () => {
    mockStore.listConversations.mockResolvedValue([
      {
        id: 7,
        userId: 1,
        title: 'Saved chat',
        agentId: 'research',
        messageCount: 0,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    mockSessionStore.set('orbit.chat.draft.1.research.7', 'Restored draft');

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() =>
      expect(view.getByLabelText('Message').props.value).toBe('Restored draft')
    );

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Edited draft');
    });

    await waitFor(
      () => expect(mockSessionStore.get('orbit.chat.draft.1.research.7')).toBe('Edited draft'),
      { timeout: 1000 }
    );
  });

  it('hides the empty activity card and shows actions on the latest messages', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Original question', traces: [], artifacts: [], createdAt: 1 },
      { id: 2, role: 'assistant', content: 'Original answer', traces: [], artifacts: [], createdAt: 2 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByText('Original answer')).toBeTruthy());
    expect(view.queryByText('No actions recorded for this chat yet.')).toBeNull();
    expect(view.getAllByLabelText('Copy message')).toHaveLength(2);
    expect(view.getByLabelText('Regenerate reply')).toBeTruthy();
    expect(view.getByLabelText('Edit message')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Edit message'));
    });

    expect(view.getByLabelText('Message').props.value).toBe('Original question');
  });

  it('toggles like and dislike on a reply and persists the choice', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
      { id: 2, role: 'assistant', content: 'Answer', traces: [], artifacts: [], createdAt: 2 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('More message actions')).toBeTruthy());
    fireEvent.press(view.getByLabelText('More message actions'));
    await waitFor(() => expect(view.getByLabelText('Like reply')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByLabelText('Like reply'));
    });

    await waitFor(() =>
      expect(mockStore.setMessageFeedback).toHaveBeenCalledWith(1, 7, 2, 'like')
    );
    expect(view.getByLabelText('Remove like')).toBeTruthy();
    expect(mockStoredMessages[1].feedback).toBe('like');

    await act(async () => {
      fireEvent.press(view.getByLabelText('Dislike reply'));
    });

    await waitFor(() =>
      expect(mockStore.setMessageFeedback).toHaveBeenCalledWith(1, 7, 2, 'dislike')
    );
    expect(view.getByLabelText('Remove dislike')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Remove dislike'));
    });

    await waitFor(() =>
      expect(mockStore.setMessageFeedback).toHaveBeenCalledWith(1, 7, 2, null)
    );
    expect(view.getByLabelText('Like reply')).toBeTruthy();
    expect(mockStoredMessages[1].feedback).toBeUndefined();
  });

  it('copies a message through the clipboard helper', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Copy me', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Copy message')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Copy message'));
    });

    await waitFor(() => expect(mockClipboard.setStringAsync).toHaveBeenCalledWith('Copy me'));
  });

  it('shows one compact thinking indicator until text starts streaming', async () => {
    let emit!: (text: string) => void;
    let finish!: (result: unknown) => void;

    mockAgent.runAgent.mockImplementation(
      (input: any) =>
        new Promise((resolve) => {
          emit = input.onTextDelta;
          finish = resolve;
        })
    );

    const view = await render(<AgentChatView agent={AGENT} />);

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Think first');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(view.getByTestId('thinking-indicator')).toBeTruthy());
    expect(view.getAllByTestId('thinking-indicator')).toHaveLength(1);
    expect(view.getByLabelText('Working on it…')).toBeTruthy();

    await act(async () => {
      emit('A first word');
    });

    await waitFor(() => expect(view.queryByTestId('thinking-indicator')).toBeNull());

    await act(async () => {
      finish({ reply: 'Done', traces: [], artifacts: [], toolEvents: [], mode: 'ai' });
    });
  });

  it('offers derived follow-ups under the latest completed reply', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Explain the plan', traces: [], artifacts: [], createdAt: 1 },
      {
        id: 2,
        role: 'assistant',
        content: 'A detailed answer. '.repeat(20),
        traces: [],
        artifacts: [],
        createdAt: 2,
      },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() =>
      expect(view.getByLabelText('Suggested follow-up: Give me a shorter summary')).toBeTruthy()
    );
    expect(view.getByLabelText('Suggested follow-up: What should I do next?')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Suggested follow-up: What should I do next?'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    const userCalls = mockStore.addMessage.mock.calls.filter((call) => call[2] === 'user');
    expect(userCalls[userCalls.length - 1][3]).toBe('What should I do next?');
  });

  it('hides follow-ups while a turn is streaming and never repeats asked prompts', async () => {
    let finish!: (result: unknown) => void;

    mockAgent.runAgent.mockImplementation(
      (input: any) =>
        new Promise((resolve) => {
          input.onTextDelta('Streaming');
          finish = resolve;
        })
    );

    seedConversation([
      {
        id: 1,
        role: 'user',
        content: 'What should I do next?',
        traces: [],
        artifacts: [],
        createdAt: 1,
      },
      {
        id: 2,
        role: 'assistant',
        content: 'A detailed answer. '.repeat(20),
        traces: [],
        artifacts: [],
        createdAt: 2,
      },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() =>
      expect(view.getByLabelText('Suggested follow-up: Give me a shorter summary')).toBeTruthy()
    );
    expect(view.queryByLabelText('Suggested follow-up: What should I do next?')).toBeNull();
    expect(view.getByLabelText('Suggested follow-up: Give me a shorter summary')).toBeTruthy();

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Another turn');
    });
    expect(view.queryByLabelText(/Suggested follow-up:/)).toBeNull();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(view.getByLabelText('Stop Orbit')).toBeTruthy());
    expect(view.queryByLabelText(/Suggested follow-up:/)).toBeNull();

    await act(async () => {
      finish({ reply: 'Done', traces: [], artifacts: [], toolEvents: [], mode: 'ai' });
    });
  });

  it('regenerates from the last user message without persisting another one', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Original question', traces: [], artifacts: [], createdAt: 1 },
      { id: 2, role: 'assistant', content: 'Original answer', traces: [], artifacts: [], createdAt: 2 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Regenerate reply')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Regenerate reply'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    const input = mockAgent.runAgent.mock.calls[0][0] as {
      history: { role: string; content: string }[];
    };
    expect(input.history).toEqual([
      { role: 'user', content: 'Original question', attachments: [] },
    ]);
    expect(mockStore.addMessage.mock.calls.filter((call) => call[2] === 'user')).toHaveLength(0);
    expect(mockStore.updateMessage).toHaveBeenCalledWith(
      1,
      7,
      2,
      'Done',
      [],
      [],
      expect.objectContaining({ agentId: 'research' })
    );
    await waitFor(() => expect(mockStoredMessages).toHaveLength(2));
    expect(mockStoredMessages[1]).toMatchObject({ id: 2, content: 'Done' });
  });

  it('ignores a rapid second send instead of persisting a duplicate reply', async () => {
    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Send once');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    expect(mockStore.addMessage.mock.calls.filter((call) => call[2] === 'user')).toHaveLength(1);
    expect(mockStore.addMessage.mock.calls.filter((call) => call[2] === 'assistant')).toHaveLength(1);
  });

  it('uses one root keyboard-avoiding layout and no extra keyboard listeners', async () => {
    const listenerSpy = jest.spyOn(Keyboard, 'addListener');

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    expect(view.getByTestId('chat-keyboard-avoiding-padding')).toBeTruthy();
    expect(
      listenerSpy.mock.calls.filter(([event]) => event === 'keyboardDidShow')
    ).toHaveLength(0);
    listenerSpy.mockRestore();
  });

  it('keeps an 8dp gap above the keyboard', async () => {
    mockTabletLayout.layout.keyboardVisible = true;

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    expect(view.queryByText(/Images and text documents stay on this device/)).toBeNull();
    const composerWrap = view.getByTestId('chat-composer-wrap');
    expect(composerWrap?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ paddingBottom: 8 })])
    );
  });

  it('uses the shared Message placeholder in master chat', async () => {
    const master = { ...AGENT, id: 'master', name: 'Master Agent', role: 'master' as const };

    const view = await render(<AgentChatView agent={master} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
  });

  it('grows a multiline draft up to the portrait cap and then scrolls', async () => {
    mockTabletLayout.layout.width = 390;
    mockTabletLayout.layout.height = 844;
    mockTabletLayout.layout.layoutWidth = 390;
    mockTabletLayout.layout.layoutHeight = 844;
    mockTabletLayout.layout.keyboardVisible = false;

    const view = await render(<AgentChatView agent={AGENT} />);
    const input = view.getByLabelText('Message');

    expect(input.props.multiline).toBe(true);

    await act(async () => {
      fireEvent(input, 'contentSizeChange', { nativeEvent: { contentSize: { height: 40 } } });
    });
    expect(StyleSheet.flatten(input.props.style)).toEqual(
      expect.objectContaining({ height: 64, maxHeight: 134 })
    );
    expect(input.props.scrollEnabled).toBe(false);

    await act(async () => {
      fireEvent(input, 'contentSizeChange', { nativeEvent: { contentSize: { height: 240 } } });
    });
    expect(StyleSheet.flatten(input.props.style)).toEqual(
      expect.objectContaining({ height: 134, maxHeight: 134 })
    );
    expect(input.props.scrollEnabled).toBe(true);
  });

  it('applies compact spacing in landscape', async () => {
    mockTabletLayout.layout.width = 844;
    mockTabletLayout.layout.height = 390;
    mockTabletLayout.layout.layoutWidth = 844;
    mockTabletLayout.layout.layoutHeight = 390;

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    const list = view.getByTestId('chat-message-list');
    expect(list.props.contentContainerStyle).toEqual(
      expect.arrayContaining([expect.objectContaining({ paddingHorizontal: 16 })])
    );
    expect(StyleSheet.flatten(view.getByLabelText('Message').props.style)).toEqual(
      expect.objectContaining({ maxHeight: 90 })
    );
  });

  it('shows a jump-to-latest control only after scrolling away from the bottom', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Scroll test', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByText('Scroll test')).toBeTruthy());
    expect(view.queryByLabelText('Jump to latest')).toBeNull();

    await act(async () => {
      fireEvent(view.getByTestId('chat-message-list'), 'scrollBeginDrag');
      fireEvent(view.getByTestId('chat-message-list'), 'scroll', {
        nativeEvent: {
          contentOffset: { x: 0, y: 0 },
          contentSize: { width: 320, height: 1200 },
          layoutMeasurement: { width: 320, height: 500 },
        },
      });
    });

    expect(view.getByLabelText('Jump to latest')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Jump to latest'));
    });

    expect(view.queryByLabelText('Jump to latest')).toBeNull();
  });

  it('announces one finished reply and hides the banner for a verified answer', async () => {
    const view = await render(<AgentChatView agent={AGENT} />);

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Quick question');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(view.getByText('Done')).toBeTruthy());
    expect(mockAnnounce).toHaveBeenCalledWith('Reply finished.');
    expect(mockAnnounce).toHaveBeenCalledTimes(1);
    expect(view.queryByText(/Task .* completed/)).toBeNull();
  });

  it('shows a task notice only when the user still needs to act', async () => {
    mockAgent.runAgent.mockResolvedValue({
      reply: 'Needs a decision',
      traces: [],
      artifacts: [],
      toolEvents: [],
      mode: 'ai',
      status: 'needs_review',
      taskId: 'task-123',
      verification: {
        verified: false,
        status: 'unverified',
        reason: 'Review the proposed change.',
        evidence: {},
      },
    });

    const view = await render(<AgentChatView agent={AGENT} />);

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Message'), 'Make a change');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send message'));
    });

    await waitFor(() => expect(view.getByText('Needs a decision')).toBeTruthy());
    expect(view.getByText(/Task .* needs review/)).toBeTruthy();
    expect(view.getByText('Review the proposed change.')).toBeTruthy();
    expect(view.queryByText(/task-123/)).toBeNull();
  });

  it('shows the conversation title and agent subtitle in the header', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0));
    expect(view.getByText('Main thread · Research Agent')).toBeTruthy();
  });

  it('offers starter prompts that can begin a chat', async () => {
    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByText('Chat with Research Agent')).toBeTruthy());
    const suggestion = 'Explain a concept in simple terms';
    expect(view.getByLabelText(`Suggestion: ${suggestion}`)).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText(`Suggestion: ${suggestion}`));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
    const input = mockAgent.runAgent.mock.calls[0][0] as {
      history: { role: string; content: string }[];
    };
    expect(input.history[input.history.length - 1].content).toBe(suggestion);
  });

  it('offers Summarize my status with AI after a status overview answer', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'aaj ka kaam', traces: [], artifacts: [], createdAt: 1 },
      {
        id: 2,
        role: 'assistant',
        content: '#Design — 2 open tasks',
        traces: [],
        artifacts: [],
        createdAt: 2,
        statusOverview: {
          channels: [
            { channelId: 'ch_design', name: 'Design', deepLink: '/channels/ch_design' },
          ],
        },
      },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() =>
      expect(view.getByLabelText('Suggested follow-up: Summarize my status with AI')).toBeTruthy()
    );

    await act(async () => {
      fireEvent.press(view.getByLabelText('Suggested follow-up: Summarize my status with AI'));
    });

    await waitFor(() => expect(mockAgent.runAgent).toHaveBeenCalledTimes(1));
  });

  it('starts a new chat from the chat options', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0));
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    await act(async () => {
      fireEvent.press(await view.findByLabelText('New chat'));
    });

    await waitFor(() =>
      expect(mockStore.createConversation).toHaveBeenCalledWith(1, 'New chat', 'research')
    );
  });

  it('explains when New chat is already an empty chat', async () => {
    mockStore.listConversations.mockResolvedValue([
      {
        id: 9,
        userId: 1,
        title: 'New chat',
        agentId: 'research',
        messageCount: 0,
        createdAt: 2,
        updatedAt: 2,
      },
    ]);
    mockStore.listMessages.mockResolvedValue([]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getByLabelText('Message')).toBeTruthy());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    await act(async () => {
      fireEvent.press(await view.findByLabelText('New chat'));
    });

    await waitFor(() =>
      expect(
        view.getByText('You are already in a new chat. Send a message to start.')
      ).toBeTruthy()
    );
    expect(mockStore.createConversation).not.toHaveBeenCalled();
  });

  it('opens the last chat with messages instead of a blank New chat', async () => {
    mockStore.listConversations.mockResolvedValue([
      {
        id: 9,
        userId: 1,
        title: 'New chat',
        agentId: 'research',
        messageCount: 0,
        createdAt: 2,
        updatedAt: 2,
      },
      {
        id: 7,
        userId: 1,
        title: 'Saved chat',
        agentId: 'research',
        messageCount: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);
    mockStore.listMessages.mockResolvedValue([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(mockStore.listMessages).toHaveBeenCalledWith(1, 7, 60));
    expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0);
  });

  it('does not bind the composer to a chat that is not available', async () => {
    mockSearchParams.c = '404';
    mockStore.getConversation.mockResolvedValueOnce(null);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() =>
      expect(view.getByText('That chat is not available on this account.')).toBeTruthy()
    );
    expect(mockStore.listMessages).not.toHaveBeenCalledWith(1, 404, 60);
  });

  it('keeps a channel chat on its single thread', async () => {
    mockSearchParams.n = '1';

    const view = await render(
      <AgentChatView
        agent={AGENT}
        channel={{ id: 'general', name: 'general', conversationId: 42, pluginName: null }}
      />
    );

    await waitFor(() => expect(mockStore.listMessages).toHaveBeenCalledWith(1, 42, 60));
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    expect(view.queryByLabelText('New chat')).toBeNull();
    expect(view.queryByLabelText('Chat history')).toBeNull();
    expect(mockStore.createConversation).not.toHaveBeenCalled();
  });

  it('opens the conversation switcher from the thread pill', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0));
    await act(async () => {
      fireEvent.press(view.getByLabelText('Switch conversation: Saved chat'));
    });

    expect(view.getByText('Conversations')).toBeTruthy();
    expect(view.getByLabelText('Main thread, one continuous conversation')).toBeTruthy();
  });

  it('opens the bound plugin from the chat options', async () => {
    const view = await render(
      <AgentChatView
        agent={AGENT}
        channel={{
          id: 'general',
          name: 'general',
          pluginId: 'ci.plugin',
          pluginIcon: 'terminal-outline',
          pluginName: 'CI Bot',
          conversationId: 42,
        }}
      />
    );

    await waitFor(() => expect(mockStore.listMessages).toHaveBeenCalledWith(1, 42, 60));
    expect(view.getByText('Channel · CI Bot')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Open CI Bot'));
    });

    expect(mockRouter.push).toHaveBeenCalledWith('/plugin/ci.plugin');
  });

  it('names the agent a channel is bound to in the bar', async () => {
    const view = await render(
      <AgentChatView
        agent={AGENT}
        channel={{
          id: 'general',
          name: 'general',
          ownerAgentId: 'research',
          conversationId: 42,
          pluginName: null,
        }}
      />
    );

    await waitFor(() => expect(mockStore.listMessages).toHaveBeenCalledWith(1, 42, 60));

    expect(view.getByText('Channel · Research Agent')).toBeTruthy();
  });

  it('saves the active master chat as a channel from the overflow menu', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);
    const master = { ...AGENT, id: 'master', name: 'Orbit', role: 'master' as const };

    const view = await render(<AgentChatView agent={master} />);

    await waitFor(() => expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0));
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });

    const saveItem = view.getByLabelText('Save as channel');
    expect(saveItem.props.accessibilityState.disabled).toBe(false);

    await act(async () => {
      fireEvent.press(saveItem);
    });

    expect(view.getByDisplayValue('Saved chat')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Create channel'));
    });

    await waitFor(() =>
      expect(mockSaveConversationAsChannel).toHaveBeenCalledWith(
        7,
        expect.objectContaining({ name: 'Saved chat', pluginId: null })
      )
    );
    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledWith('/channels/ch_saved'));
  });

  it('disables Save as channel for specialist chats', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0));
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });

    expect(view.getByLabelText('Save as channel').props.accessibilityState.disabled).toBe(true);
  });

  it('renames the active chat from the overflow menu', async () => {
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0));
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Rename chat'));
    });

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Chat title'), 'Renamed chat');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Save chat title'));
    });

    await waitFor(() =>
      expect(mockStore.renameConversation).toHaveBeenCalledWith(1, 7, 'Renamed chat')
    );
    await waitFor(() => expect(view.getAllByText('Renamed chat').length).toBeGreaterThan(0));
  });

  it('deletes the active chat from the overflow menu', async () => {
    const alertSpy = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation(
      (_title?: string, _message?: string, buttons?: { text: string; onPress?: () => void }[]) => {
        buttons?.[1]?.onPress?.();
      }
    );
    seedConversation([
      { id: 1, role: 'user', content: 'Question', traces: [], artifacts: [], createdAt: 1 },
    ]);

    const view = await render(<AgentChatView agent={AGENT} />);

    await waitFor(() => expect(view.getAllByText('Saved chat').length).toBeGreaterThan(0));
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Delete chat'));
    });

    await waitFor(() => expect(mockStore.deleteConversation).toHaveBeenCalledWith(1, 7));
    alertSpy.mockRestore();
  });

  it('keeps creator mode available from the overflow menu', async () => {
    const view = await render(<AgentChatView agent={AGENT} allowCreatorMode />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });
    expect(view.getByLabelText('Enable creator mode')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Enable creator mode'));
    });

    expect(view.getByText('Creator mode — cordis tools active')).toBeTruthy();
  });
});
