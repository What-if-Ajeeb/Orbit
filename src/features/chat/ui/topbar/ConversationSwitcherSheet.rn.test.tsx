/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import { flattenStyle } from '@/testing/typography-walk';

import { ConversationSwitcherSheet } from './ConversationSwitcherSheet';

const mockNavigate = jest.fn();
const mockPush = jest.fn();
const mockSetScope = jest.fn();
const mockCreateChannel = jest.fn(async () => ({ id: 'ch_new' }));
const mockUpdateChannel = jest.fn(async () => undefined);
const mockMute = jest.fn(async () => undefined);
const mockArchive = jest.fn(async () => undefined);
const mockMove = jest.fn(async () => undefined);
let mockTablet = false;

const mockChannels = [
  {
    id: 'ch_1',
    name: 'travel',
    muted: false,
    position: 0,
    archivedAt: null,
  },
];

const mockSwitcherData = {
  mainSelected: false,
  channels: [
    {
      id: 'ch_1',
      name: 'travel',
      subtitle: 'Trips and bookings',
      unread: true,
      selected: true,
      icon: 'map-outline',
      pluginId: null,
    },
  ],
  history: [{ id: 3, title: 'Older chat', dateLabel: '2h ago' }],
  scope: { kind: 'channel', channelId: 'ch_1' },
  setScope: (...args: unknown[]) => mockSetScope(...args),
  agentModelLabel: 'Master Agent · Ollama',
};

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    accentSoft: '#421',
  };

  return {
    useAppTheme: () => ({ colors, glass: { fill: '#111' }, isLight: false }),
    useStyles: (factory: (theme: unknown) => unknown) =>
      factory({ colors, glass: { fill: '#111' }, isLight: false }),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate, push: mockPush }),
}));

jest.mock('@expo/ui', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  const Host = ({ children }: { children?: React.ReactNode }) =>
    ReactModule.createElement(View, null, children);

  return {
    BottomSheet: Host,
    RNHostView: Host,
  };
});

jest.mock('@/platform/layout/tablet-layout-context', () => ({
  useTabletLayout: () => ({ layout: { isTablet: mockTablet } }),
}));

jest.mock('@/features/navigation', () => ({
  useScope: () => ({
    scope: { kind: 'everything' },
    setScope: (...args: unknown[]) => mockSetScope(...args),
    label: 'Everything',
    options: [],
    notice: null,
  }),
}));

jest.mock('@/features/channels', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');

  return {
    useChannels: () => ({
      channels: mockChannels,
      createChannel: mockCreateChannel,
      updateChannel: mockUpdateChannel,
      setChannelMuted: mockMute,
      archiveChannel: mockArchive,
      moveChannel: mockMove,
    }),
    ChannelActionsSheet: ({ channel }: { channel: { name: string } | null }) =>
      channel ? ReactModule.createElement(Text, { testID: 'channel-actions' }, `Actions ${channel.name}`) : null,
    ChannelEditorSheet: ({ mode }: { mode: string }) =>
      ReactModule.createElement(Text, { testID: 'channel-editor' }, mode),
  };
});

const mockUseSwitcherData = jest.fn(() => mockSwitcherData);

jest.mock('./useConversationSwitcherData', () => ({
  useConversationSwitcherData: () => mockUseSwitcherData(),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);
  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

async function renderSheet(
  overrides: Partial<React.ComponentProps<typeof ConversationSwitcherSheet>> = {}
) {
  const onClose = jest.fn();
  const onSelectModel = jest.fn();
  const onSelectConversation = jest.fn();
  const element = (
    <ConversationSwitcherSheet
      visible
      onClose={onClose}
      conversations={[
        {
          id: 3,
          title: 'Older chat',
          messageCount: 2,
          channelId: null,
          updatedAt: 1,
        } as never,
      ]}
      activeId={null}
      agentName="Master Agent"
      modelName="Ollama"
      onSelectModel={onSelectModel}
      onSelectConversation={onSelectConversation}
      {...overrides}
    />
  );
  const view = await render(element);

  return { view, element, onClose, onSelectModel, onSelectConversation };
}

describe('ConversationSwitcherSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTablet = false;
    mockSwitcherData.mainSelected = false;
    mockSwitcherData.channels[0].selected = true;
    mockSwitcherData.channels[0].unread = true;
  });

  it('renders the sections, selected state, unread dot and model row', async () => {
    const { view } = await renderSheet();

    expect(view.getByText('Conversations')).toBeTruthy();
    expect(view.getByText('Main thread')).toBeTruthy();
    expect(view.getByText('Channels')).toBeTruthy();
    expect(view.getByText('travel')).toBeTruthy();
    expect(view.getByText('Chat history')).toBeTruthy();
    expect(view.getByText('Older chat')).toBeTruthy();
    expect(view.getByText('Master Agent · Ollama')).toBeTruthy();
    expect(view.getByLabelText('travel channel, unread')).toBeTruthy();
    expect(view.getByLabelText('Main thread, one continuous conversation').props.accessibilityState).toMatchObject({ selected: false });
  });

  it('hides recent history when the chat keeps one thread', async () => {
    const { view } = await renderSheet({ historyEnabled: false });

    expect(view.queryByText('Chat history')).toBeNull();
    expect(view.queryByText('Older chat')).toBeNull();
    expect(view.queryByLabelText('See all conversations')).toBeNull();
  });

  it('opens the channel form directly', async () => {
    const { view } = await renderSheet();
    await act(async () => {
      fireEvent.press(view.getByLabelText('New channel'));
    });
    expect(view.getByText('create')).toBeTruthy();
  });

  it('opens the existing channel actions on long press', async () => {
    const { view } = await renderSheet();
    await act(async () => {
      fireEvent(view.getByLabelText('travel channel, unread'), 'longPress');
    });
    expect(view.getByText('Actions travel')).toBeTruthy();
  });

  it('routes See all conversations and closes', async () => {
    const { view, onClose } = await renderSheet();
    fireEvent.press(view.getByLabelText('See all conversations'));
    expect(mockPush).toHaveBeenCalledWith('/conversations');
    expect(onClose).toHaveBeenCalled();
  });

  it('opens the model picker from the bottom row', async () => {
    const { view, onClose, onSelectModel } = await renderSheet();
    fireEvent.press(view.getByLabelText('Agent and model, Master Agent · Ollama'));
    expect(onSelectModel).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalled();
  });

  it('selects a channel through the existing scope navigation', async () => {
    mockSwitcherData.channels[0].selected = false;
    const { view, onClose } = await renderSheet();
    fireEvent.press(view.getByLabelText('travel channel, unread'));
    expect(mockSetScope).toHaveBeenCalledWith({ kind: 'channel', channelId: 'ch_1' });
    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_1');
    expect(onClose).toHaveBeenCalled();
  });

  it('is a no-op when the current item is chosen', async () => {
    mockSwitcherData.mainSelected = true;
    const { view, onClose } = await renderSheet();
    fireEvent.press(view.getByLabelText('Main thread, one continuous conversation'));
    expect(mockSetScope).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the modal focus trap and caps the tablet width', async () => {
    mockTablet = true;
    const { view } = await renderSheet();
    const content = view.getByTestId('conversation-switcher-content');
    expect(content.props.accessibilityViewIsModal).toBe(true);
    expect(flattenStyle(content.props.style)).toMatchObject({ maxWidth: 520 });
  });

  it('does not repaint when the parent rerenders with the same props', async () => {
    const { view, element } = await renderSheet();
    expect(mockUseSwitcherData).toHaveBeenCalledTimes(1);

    for (let tick = 0; tick < 20; tick += 1) {
      await act(async () => {
        view.rerender(element);
      });
    }

    expect(mockUseSwitcherData).toHaveBeenCalledTimes(1);
  });

  it('shows a running channel with the muted dot', async () => {
    mockSwitcherData.channels[0].unread = false;
    const { view } = await renderSheet({
      channelActivity: { ch_1: { needsInput: false, running: true } },
    });

    expect(view.getByLabelText('travel channel, running')).toBeTruthy();
  });

  it('raises a running channel to attention when it needs input', async () => {
    mockSwitcherData.channels[0].unread = false;
    const { view } = await renderSheet({
      channelActivity: { ch_1: { needsInput: true, running: true } },
    });

    expect(view.getByLabelText('travel channel, needs attention')).toBeTruthy();
  });

  it('keeps unread above running for a channel dot', async () => {
    const { view } = await renderSheet({
      channelActivity: { ch_1: { needsInput: false, running: true } },
    });

    expect(view.getByLabelText('travel channel, unread')).toBeTruthy();
  });
});
