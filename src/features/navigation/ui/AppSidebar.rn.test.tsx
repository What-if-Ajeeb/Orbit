/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { Alert, Animated } from 'react-native';
import { act, fireEvent, render, userEvent, waitFor } from '@testing-library/react-native';

import { AppSidebar, getInitials, PRIMARY_NAV_ITEMS, SidebarContent } from '@/features/navigation/ui/AppSidebar';

const mockClose = jest.fn();
const mockOpen = jest.fn();
const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockSwitchAccount = jest.fn(async (..._args: unknown[]) => undefined);
const mockSetScope = jest.fn();
const mockDb = {};
let mockSidebarOpen = true;

type MockChannel = {
  id: string;
  userId: number;
  name: string;
  icon: 'mail-outline' | null;
  purpose: string | null;
  pluginId: string | null;
  setId: string | null;
  position: number;
  muted: boolean;
  lastReadAt: number | null;
  archivedAt: number | null;
  createdAt: number;
  conversationId: number | null;
  unread: boolean;
};

type MockSet = {
  id: string;
  userId: number;
  name: string;
  icon: null;
  position: number;
  createdAt: number;
  archivedAt: null;
};

const mockChannelState = {
  channels: [] as MockChannel[],
  sets: [] as MockSet[],
  ready: true,
  error: null as string | null,
};

const mockChannelActions = {
  refresh: jest.fn(async () => undefined),
  createChannel: jest.fn(async (..._args: unknown[]) => ({
    id: 'ch_new',
    name: 'New channel',
  })),
  createChannelForPlugin: jest.fn(async (..._args: unknown[]) => undefined),
  renameChannel: jest.fn(async (..._args: unknown[]) => undefined),
  updateChannel: jest.fn(async (..._args: unknown[]) => undefined),
  setChannelMuted: jest.fn(async (..._args: unknown[]) => undefined),
  setChannelPlugin: jest.fn(async (..._args: unknown[]) => undefined),
  archiveChannel: jest.fn(async (..._args: unknown[]) => undefined),
  moveChannel: jest.fn(async (..._args: unknown[]) => undefined),
  markChannelRead: jest.fn(async (..._args: unknown[]) => undefined),
  createSet: jest.fn(async (name: string, icon?: string | null) => ({
    id: 'cs_new',
    userId: 1,
    name,
    icon: icon ?? null,
    position: 0,
    createdAt: 1,
    archivedAt: null,
  })),
  renameSet: jest.fn(async (setId: string, name: string) => ({
    id: setId,
    userId: 1,
    name,
    icon: null,
    position: 0,
    createdAt: 1,
    archivedAt: null,
  })),
  archiveSet: jest.fn(async (..._args: unknown[]) => undefined),
  deleteSet: jest.fn(async (..._args: unknown[]) => undefined),
  reorderSets: jest.fn(async (..._args: unknown[]) => undefined),
  assignChannelToSet: jest.fn(async (..._args: unknown[]) => undefined),
};

const mockPluginSnapshot = {
  navigation: [] as Record<string, unknown>[],
  summaries: [] as Record<string, unknown>[],
};

const mockConversation = {
  id: 7,
  userId: 1,
  title: 'Weekly email review',
  agentId: 'master',
  channelId: null,
  messageCount: 4,
  createdAt: 1,
  updatedAt: 2,
};

const mockChatStore = {
  listConversations: jest.fn(async (..._args: unknown[]) => [mockConversation]),
};

function makeChannel(overrides: Partial<MockChannel>) {
  return {
    id: 'ch_design',
    userId: 1,
    name: 'Design',
    icon: null,
    purpose: null,
    pluginId: null,
    setId: null,
    position: 0,
    muted: false,
    lastReadAt: null,
    archivedAt: null,
    createdAt: 1,
    conversationId: null,
    unread: false,
    ...overrides,
  };
}

function makeSet(overrides: Partial<MockSet> = {}): MockSet {
  return {
    id: 'cs_work',
    userId: 1,
    name: 'Work',
    icon: null,
    position: 0,
    createdAt: 1,
    archivedAt: null,
    ...overrides,
  };
}

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, { glyphMap: {} }),
    glyphMap: {},
  };
});

jest.mock('@/shared/ui/Brand', () => {
  const ReactModule = require('react');

  return {
    Brand: () => ReactModule.createElement(require('react-native').View, null, null),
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
    accent: '#f80',
    accentSoft: '#421',
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
  };

  return {
    useAppTheme: () => ({ colors, glass: { border: '#333' }, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({
    user: { id: 1, name: 'Ajeeb', email: 'ajeeb@example.com' },
    accounts: [{ id: 1, name: 'Ajeeb', email: 'ajeeb@example.com' }],
    switchAccount: (...args: unknown[]) => mockSwitchAccount(...args),
  }),
}));

jest.mock('@/shared/shell/sidebar-context', () => ({
  useSidebar: () => ({
    isOpen: mockSidebarOpen,
    open: (...args: unknown[]) => mockOpen(...args),
    close: (...args: unknown[]) => mockClose(...args),
  }),
}));

jest.mock('@/features/plugins/state/context', () => ({
  usePluginSnapshot: () => mockPluginSnapshot,
}));

jest.mock('@/features/channels/state/context', () => ({
  useChannels: () => ({
    ...mockChannelState,
    ...mockChannelActions,
  }),
}));

jest.mock('@/features/navigation/state/scope-context', () => ({
  useScope: () => ({
    scope: { kind: 'everything' },
    setScope: (...args: unknown[]) => mockSetScope(...args),
    label: 'Everything',
    options: [],
    notice: null,
  }),
}));

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => mockDb,
}));

jest.mock('expo-router', () => ({
  router: {
    navigate: (...args: unknown[]) => mockNavigate(...args),
    replace: (...args: unknown[]) => mockReplace(...args),
    push: jest.fn(),
  },
  usePathname: () => '/settings',
  useFocusEffect: (callback: () => unknown) => {
    require('react').useEffect(callback, []);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/engine/chat/chat', () => ({
  getChatStore: () => mockChatStore,
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

// The drawer mounts Animated views and a scroll view; give the renderer enough
// time on cold Jest workers without slowing down the rest of the suite.
jest.setTimeout(30000);

describe('AppSidebar', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockSidebarOpen = true;
    mockChannelState.channels = [];
    mockChannelState.sets = [];
    mockChannelState.ready = true;
    mockChannelState.error = null;
    mockPluginSnapshot.navigation = [];
    mockPluginSnapshot.summaries = [];
    mockChatStore.listConversations.mockResolvedValue([mockConversation]);
    mockChannelActions.createChannel.mockResolvedValue({
      id: 'ch_new',
      name: 'New channel',
    });
    jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
      start: (callback?: Animated.EndCallback) => {
        value.setValue(config.toValue as number);
        callback?.({ finished: true });
      },
      stop: () => undefined,
      reset: () => undefined,
    }));
  });

  it('builds two-letter avatar initials from full names', () => {
    expect(getInitials('Ada Lovelace')).toBe('AL');
    expect(getInitials('Ada')).toBe('A');
  });

  it('shows the six primary workspace destinations', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.getByText('Chats')).toBeTruthy();
    expect(view.getByText('Projects')).toBeTruthy();
    expect(view.getByText('Plugins')).toBeTruthy();
    expect(view.getByText('Marketplace')).toBeTruthy();
    expect(view.getByText('Buddy')).toBeTruthy();
    expect(view.getByText('Settings')).toBeTruthy();
  });

  it('keeps secondary and advanced destinations out of the sidebar', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.queryByText('More workspace')).toBeNull();
    expect(view.queryByText('Manage chat history')).toBeNull();
    expect(view.queryByText('Advanced')).toBeNull();
  });

  it('navigates to the real Projects route and closes the drawer', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByText('Projects'));

    expect(mockNavigate).toHaveBeenCalledWith('/projects');
    expect(mockClose).toHaveBeenCalled();
  });

  it('opens Settings from the primary navigation', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByText('Settings'));

    expect(mockNavigate).toHaveBeenCalledWith('/settings');
    expect(mockClose).toHaveBeenCalled();
  });

  it('opens account settings when no other account is available', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Account settings'));

    expect(mockNavigate).toHaveBeenCalledWith('/settings/account');
    expect(mockClose).toHaveBeenCalled();
  });

  it('opens a readable recent conversation and excludes channel chats', async () => {
    const view = await render(<AppSidebar />);

    await waitFor(() => {
      expect(view.getByLabelText('Open chat Weekly email review')).toBeTruthy();
    });

    expect(mockChatStore.listConversations).toHaveBeenCalledWith(1, 50, undefined, {
      excludeChannels: true,
    });

    fireEvent.press(view.getByLabelText('Open chat Weekly email review'));

    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/chat?c=7'));
  });

  it('truncates recents and opens the selected conversation', async () => {
    mockChatStore.listConversations.mockResolvedValueOnce(
      Array.from({ length: 9 }, (_, index) => ({
        ...mockConversation,
        id: index + 1,
        title: `Recent ${index + 1}`,
      }))
    );

    const view = await render(<AppSidebar />);

    await waitFor(() => {
      expect(view.getAllByLabelText(/^Open chat Recent /)).toHaveLength(5);
    });

    fireEvent.press(view.getByLabelText('Open chat Recent 5'));

    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/chat?c=5'));
  });

  it('keeps New chat available from the drawer footer', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Start a new chat'));

    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/chat?n=1'));
  });

  it('collapses from the header button', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Collapse sidebar'));

    expect(mockClose).toHaveBeenCalled();
  });

  it('opens each primary destination from its own row', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    for (const item of PRIMARY_NAV_ITEMS) {
      mockNavigate.mockClear();
      await act(async () => {
        fireEvent.press(view.getByText(item.label));
      });
      expect(mockNavigate).toHaveBeenCalledWith(item.href);
    }
    view.unmount();
  });

  it('exposes an edge swipe zone while collapsed', async () => {
    mockSidebarOpen = false;
    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.getByLabelText('Swipe right to open navigation')).toBeTruthy();
  });

  it('never claims a touch on start in the edge zone, so taps reach the screen beneath', async () => {
    mockSidebarOpen = false;
    const view = await render(<AppSidebar />);
    await act(async () => {});

    const zone = view.getByLabelText('Swipe right to open navigation');

    // Claiming the responder on start would swallow taps inside the 24px
    // strip; the swipe must be claimed on move instead.
    expect(zone.props.onStartShouldSetResponder({})).toBe(false);
  });

  it('shows a channels empty state with a New channel action', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.getByText('Channels')).toBeTruthy();
    expect(view.getByText('Everything')).toBeTruthy();
    expect(view.getByText('No channels yet. Start one below.')).toBeTruthy();
    expect(view.getByLabelText('New channel')).toBeTruthy();
    expect(view.getByLabelText('New set')).toBeTruthy();
  });

  it('renders sets with their channels and the ungrouped channels', async () => {
    mockChannelState.sets = [
      makeSet({ id: 'cs_work', name: 'Work' }),
      makeSet({ id: 'cs_personal', name: 'Personal', position: 1 }),
    ];
    mockChannelState.channels = [
      makeChannel({ id: 'ch_design', name: 'Design', setId: 'cs_work' }),
      makeChannel({ id: 'ch_ops', name: 'Ops', position: 1, setId: null }),
    ];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.getByLabelText('Open set Work')).toBeTruthy();
    expect(view.getByLabelText('Open set Personal')).toBeTruthy();
    expect(view.getByLabelText('Ungrouped channels')).toBeTruthy();
    expect(view.getByLabelText('Design channel')).toBeTruthy();
    expect(view.getByLabelText('Ops channel')).toBeTruthy();
  });

  it('collapses and expands a set', async () => {
    mockChannelState.sets = [makeSet({ id: 'cs_work', name: 'Work' })];
    mockChannelState.channels = [
      makeChannel({ id: 'ch_design', name: 'Design', setId: 'cs_work' }),
    ];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Collapse set Work'));
    await waitFor(() => expect(view.queryByLabelText('Design channel')).toBeNull());

    fireEvent.press(view.getByLabelText('Expand set Work'));
    await waitFor(() => expect(view.getByLabelText('Design channel')).toBeTruthy());
  });

  it('narrows the scope when a set is selected', async () => {
    mockChannelState.sets = [makeSet({ id: 'cs_work', name: 'Work' })];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Open set Work'));

    expect(mockSetScope).toHaveBeenCalledWith({ kind: 'set', setId: 'cs_work' });
  });

  it('creates a set from the New set sheet', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('New set'));

    await waitFor(() => {
      expect(view.getByLabelText('Set name')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Set name'), 'Research');
    });

    await act(async () => {
      fireEvent.press(view.getByLabelText('Create set'));
    });

    await waitFor(() => {
      expect(mockChannelActions.createSet).toHaveBeenCalledWith('Research', null);
    });
  });

  it('shows the channel purpose under its name', async () => {
    mockChannelState.channels = [
      makeChannel({ name: 'Design', purpose: 'Product and brand decisions' }),
    ];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.getByText('Design')).toBeTruthy();
    expect(view.getByText('Product and brand decisions')).toBeTruthy();
  });

  it('opens a channel from the sidebar', async () => {
    mockChannelState.channels = [makeChannel({})];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Design channel'));

    expect(mockSetScope).toHaveBeenCalledWith({ kind: 'channel', channelId: 'ch_design' });
    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_design');
    expect(mockClose).toHaveBeenCalled();
  });

  it('announces unread and muted channel state', async () => {
    mockChannelState.channels = [
      makeChannel({ id: 'ch_design', name: 'Design', unread: true }),
      makeChannel({
        id: 'ch_ops',
        name: 'Ops',
        position: 1,
        unread: true,
        muted: true,
      }),
    ];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.getByLabelText('Design channel, unread')).toBeTruthy();
    expect(view.getByLabelText('Ops channel, unread, muted')).toBeTruthy();
  });

  it('creates a channel from the New channel sheet and opens it', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('New channel'));

    await waitFor(() => {
      expect(view.getByLabelText('Channel name')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Channel name'), 'Product design');
    });
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Create channel' }));
    });

    await waitFor(() => {
      expect(mockChannelActions.createChannel).toHaveBeenCalledWith({
        name: 'Product design',
        icon: null,
        purpose: null,
        pluginId: null,
        ownerAgentId: null,
        onlyBoundPluginTools: false,
      });
    });
    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_new');
  });

  it('edits a channel from its action menu', async () => {
    mockChannelState.channels = [makeChannel({})];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    const user = userEvent.setup();
    await user.longPress(view.getByLabelText('Design channel'));
    fireEvent.press(view.getByLabelText('Channel options for Design'));

    await waitFor(() => {
      expect(view.getByText('Edit channel')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(view.getByLabelText('Edit channel'));
    });

    await waitFor(() => {
      expect(view.getByLabelText('Channel name')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Channel name'), 'Product design');
    });
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Save channel' }));
    });

    await waitFor(() => {
      expect(mockChannelActions.updateChannel).toHaveBeenCalledWith('ch_design', {
        name: 'Product design',
        icon: null,
        purpose: null,
        pluginId: null,
        ownerAgentId: null,
        onlyBoundPluginTools: false,
        setId: null,
      });
    });
  });

  it('mutes a channel from its action menu', async () => {
    mockChannelState.channels = [makeChannel({})];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    const user = userEvent.setup();
    await user.longPress(view.getByLabelText('Design channel'));
    fireEvent.press(view.getByLabelText('Channel options for Design'));
    fireEvent.press(await view.findByLabelText('Mute channel'));

    await waitFor(() => {
      expect(mockChannelActions.setChannelMuted).toHaveBeenCalledWith('ch_design', true);
    });
  });

  it('changes the plugin label for a channel', async () => {
    mockChannelState.channels = [makeChannel({})];
    mockPluginSnapshot.summaries = [
      {
        manifest: { pluginId: 'calendar', name: 'Calendar', icon: 'calendar-outline' },
        status: 'enabled',
        legacy: false,
      },
    ];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    const user = userEvent.setup();
    await user.longPress(view.getByLabelText('Design channel'));
    fireEvent.press(view.getByLabelText('Channel options for Design'));
    fireEvent.press(await view.findByLabelText('Change plugin'));

    fireEvent.press(await view.findByLabelText('Use Calendar'));

    await waitFor(() => {
      expect(mockChannelActions.setChannelPlugin).toHaveBeenCalledWith(
        'ch_design',
        'calendar'
      );
    });
  });

  it('moves a channel without dragging from the action menu', async () => {
    mockChannelState.channels = [
      makeChannel({ id: 'ch_design', name: 'Design' }),
      makeChannel({ id: 'ch_ops', name: 'Ops', position: 1 }),
    ];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    const user = userEvent.setup();
    await user.longPress(view.getByLabelText('Design channel'));
    fireEvent.press(view.getByLabelText('Channel options for Design'));
    fireEvent.press(await view.findByLabelText('Move down'));

    await waitFor(() => {
      expect(mockChannelActions.moveChannel).toHaveBeenCalledWith('ch_design', 1);
    });
  });

  it('archives a channel after confirmation', async () => {
    mockChannelState.channels = [makeChannel({})];
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
      const actions = (buttons ?? []) as { text?: string; onPress?: () => void }[];
      actions.find((action) => action.text === 'Archive')?.onPress?.();
    });

    const view = await render(<AppSidebar />);
    await act(async () => {});

    const user = userEvent.setup();
    await user.longPress(view.getByLabelText('Design channel'));
    fireEvent.press(view.getByLabelText('Channel options for Design'));
    fireEvent.press(await view.findByLabelText('Archive channel'));

    expect(alertSpy).toHaveBeenCalledWith(
      'Archive #Design?',
      expect.stringContaining('stays in All chats'),
      expect.any(Array)
    );
    await waitFor(() => {
      expect(mockChannelActions.archiveChannel).toHaveBeenCalledWith('ch_design');
    });
  });

  it('offers chat history from Recents', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Open chat history'));

    expect(mockNavigate).toHaveBeenCalledWith('/conversations');
  });

  it('keeps the account footer free of a dropdown arrow', async () => {
    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.getByLabelText('Account settings')).toBeTruthy();
    expect(view.queryByLabelText('Switch account')).toBeNull();
  });

  it('collapses and expands the channels section', async () => {
    mockChannelState.channels = [makeChannel({})];

    const view = await render(<AppSidebar />);
    await act(async () => {});
    fireEvent.press(view.getByLabelText(/^Channels,/));
    await waitFor(() => expect(view.queryByLabelText('Design channel')).toBeNull());

    fireEvent.press(view.getByLabelText(/^Channels,/));
    await waitFor(() => expect(view.getByLabelText('Design channel')).toBeTruthy());
  });

  it('reveals channel actions only after a long press', async () => {
    mockChannelState.channels = [makeChannel({})];

    const view = await render(<AppSidebar />);
    await act(async () => {});

    expect(view.queryByLabelText('Channel options for Design')).toBeNull();

    const user = userEvent.setup();
    await user.longPress(view.getByLabelText('Design channel'));

    await waitFor(() => expect(view.getByLabelText('Channel options for Design')).toBeTruthy());
  });

  it('keeps channel icons and labels in the collapsed rail', async () => {
    mockChannelState.channels = [makeChannel({ unread: true })];
    const onCollapse = jest.fn();
    const onNavigate = jest.fn();

    const view = await render(
      <SidebarContent
        variant="persistent"
        collapsed
        onCollapse={onCollapse}
        onNavigate={onNavigate}
      />
    );
    await act(async () => {});

    fireEvent.press(view.getByLabelText('Expand sidebar'));
    fireEvent.press(view.getByLabelText('Design channel, unread'));

    expect(onCollapse).toHaveBeenCalled();
    expect(onNavigate).toHaveBeenCalledWith('/channels/ch_design');
    expect(view.getByLabelText('New channel')).toBeTruthy();
    expect(view.queryByText('Channels')).toBeNull();
    expect(view.queryByLabelText('Channel options for Design')).toBeNull();
  });

});
