/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor, userEvent } from '@testing-library/react-native';

import { ChatChannelsBar } from '@/features/chat/ui/ChatChannelsBar';
import type { Channel } from '@/engine/channels/index';

jest.setTimeout(30_000);

const mockNavigate = jest.fn();
const mockCreateChannel = jest.fn(async (..._args: unknown[]) =>
  makeChannel({ id: 'ch_new', name: 'Travel', position: 1 })
);
const mockUpdateChannel = jest.fn(async (..._args: unknown[]) => undefined);
const mockSetChannelMuted = jest.fn(async (..._args: unknown[]) => undefined);
const mockSetChannelPlugin = jest.fn(async (..._args: unknown[]) => undefined);
const mockArchiveChannel = jest.fn(async (..._args: unknown[]) => undefined);
const mockMoveChannel = jest.fn(async (..._args: unknown[]) => undefined);

let mockChannels: Channel[] = [];

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, { glyphMap: {} }),
    glyphMap: {},
  };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: (...args: unknown[]) => mockNavigate(...args) }),
}));

let mockScopeValue: {
  kind: 'everything' | 'set' | 'channel';
  setId?: string;
  channelId?: string;
} = { kind: 'everything' };
const mockSetScope = jest.fn();
const mockScopeOptions = [
  { id: 'everything', label: 'Everything', kind: 'everything' as const },
  { id: 'set_marketing', label: 'Marketing', kind: 'set' as const },
  { id: 'ch_design', label: 'Design', kind: 'channel' as const },
];

jest.mock('@/features/navigation', () => ({
  useScope: () => ({
    scope: mockScopeValue,
    setScope: (...args: unknown[]) => mockSetScope(...args),
    label:
      mockScopeValue.kind === 'everything'
        ? 'Everything'
        : mockScopeOptions.find((option) => option.id === (mockScopeValue.setId ?? mockScopeValue.channelId))
            ?.label ?? 'Everything',
    options: mockScopeOptions,
    notice: null,
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

jest.mock('@/shared/hooks/useMotion', () => ({
  useEntrance: () => ({}),
  usePressScale: () => ({
    animatedStyle: {},
    onPressIn: jest.fn(),
    onPressOut: jest.fn(),
  }),
  usePulse: () => 1,
}));

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#111',
    surface: '#1a1a1a',
    surfaceAlt: '#222',
    border: '#333',
    text: '#eee',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    accentSoft: '#421',
    danger: '#f55',
    dangerSoft: '#400',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) =>
      factory({ colors }),
  };
});

jest.mock('@/features/channels/state/context', () => ({
  useChannels: () => ({
    channels: mockChannels,
    createChannel: (...args: unknown[]) => mockCreateChannel(...args),
    updateChannel: (...args: unknown[]) => mockUpdateChannel(...args),
    setChannelMuted: (...args: unknown[]) => mockSetChannelMuted(...args),
    setChannelPlugin: (...args: unknown[]) => mockSetChannelPlugin(...args),
    archiveChannel: (...args: unknown[]) => mockArchiveChannel(...args),
    moveChannel: (...args: unknown[]) => mockMoveChannel(...args),
  }),
}));

jest.mock('@/features/channels/ui/useChannelPlugins', () => ({
  pluginIcon: () => 'person-outline',
  useChannelPlugins: () => [{ id: 'mail', name: 'Mail', icon: 'mail-outline' }],
}));

function makeChannel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'ch_design',
    userId: 1,
    name: 'Design',
    icon: 'color-palette-outline',
    purpose: 'Product and brand decisions',
    pluginId: null,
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

async function renderBar(activeChannelId: string | null = null) {
  const view = await render(<ChatChannelsBar activeChannelId={activeChannelId} />);
  await act(async () => {});
  return view;
}

describe('ChatChannelsBar', () => {
  beforeEach(() => {
    mockChannels = [makeChannel({ unread: true })];
    mockScopeValue = { kind: 'everything' };
    mockSetScope.mockClear();
    mockNavigate.mockClear();
    mockCreateChannel.mockClear();
    mockUpdateChannel.mockClear();
  });

  it('returns Main to the Everything scope', async () => {
    const view = await renderBar('ch_design');

    await act(async () => {
      fireEvent.press(view.getByLabelText('Main chat'));
    });

    expect(mockSetScope).toHaveBeenCalledWith({ kind: 'everything' });
    expect(mockNavigate).toHaveBeenCalledWith('/chat');
  });

  it('opens the thread a channel scope points at', async () => {
    mockScopeValue = { kind: 'channel', channelId: 'ch_design' };

    await renderBar();

    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_design');
  });

  it('opens a set scope on its last-used channel thread', async () => {
    mockScopeValue = { kind: 'set', setId: 'set_marketing' };
    mockChannels = [
      makeChannel({ id: 'ch_old', setId: 'set_marketing', lastReadAt: 1 }),
      makeChannel({ id: 'ch_recent', setId: 'set_marketing', lastReadAt: 9 }),
    ];

    await renderBar();

    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_recent');
  });

  it('shows the set of the active channel in the header', async () => {
    mockScopeValue = { kind: 'channel', channelId: 'ch_design' };
    mockChannels = [makeChannel({ setId: 'set_marketing' })];

    const view = await renderBar('ch_design');

    expect(view.getByText('Marketing')).toBeTruthy();
  });

  it('keeps Main selected on the main thread and opens a channel chip', async () => {
    const view = await renderBar();

    expect(view.getByLabelText('Main chat').props.accessibilityState.selected).toBe(
      true
    );

    await act(async () => {
      fireEvent.press(view.getByLabelText('Design channel, unread'));
    });

    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_design');
  });

  it('marks the active chip selected and announces its purpose', async () => {
    const view = await renderBar('ch_design');

    expect(view.getByLabelText('Design channel, unread').props.accessibilityState.selected).toBe(
      true
    );
    expect(
      view.getByLabelText('Design channel, unread').props.accessibilityHint
    ).toContain('Product and brand decisions');
  });

  it('creates a channel from the add chip and opens it', async () => {
    const view = await renderBar();

    const user = userEvent.setup();
    await user.longPress(view.getByLabelText('Design channel, unread'));

    await act(async () => {
      fireEvent.press(view.getByLabelText('New channel'));
    });

    await waitFor(() => {
      expect(view.getByLabelText('Channel name')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.changeText(view.getByLabelText('Channel name'), 'Travel');
    });
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Create channel' }));
    });

    await waitFor(() => {
      expect(mockCreateChannel).toHaveBeenCalledWith({
        name: 'Travel',
        icon: null,
        purpose: null,
        pluginId: null,
        ownerAgentId: null,
        onlyBoundPluginTools: false,
      });
    });
    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_new');
  });

  it('edits a channel from its long-press menu', async () => {
    const view = await renderBar();

    await act(async () => {
      fireEvent(view.getByLabelText('Design channel, unread'), 'longPress');
    });

    await waitFor(() => {
      expect(view.getByText('Edit channel')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(view.getByText('Edit channel'));
    });

    await waitFor(() => {
      expect(view.getByLabelText('Channel name').props.value).toBe('Design');
    });

    await act(async () => {
      fireEvent.changeText(
        view.getByLabelText('Channel purpose'),
        'Design system and launch copy'
      );
    });
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Save channel' }));
    });

    await waitFor(() => {
      expect(mockUpdateChannel).toHaveBeenCalledWith('ch_design', {
        name: 'Design',
        icon: 'color-palette-outline',
        purpose: 'Design system and launch copy',
        pluginId: null,
        ownerAgentId: null,
        onlyBoundPluginTools: false,
      });
    });
  });
});
