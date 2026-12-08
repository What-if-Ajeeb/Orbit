/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

jest.setTimeout(30_000);

const mockPush = jest.fn();
let mockChannels: {
  id: string;
  name: string;
  ownerAgentId: string | null;
}[] = [];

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
    background: '#fff', surface: '#fff', surfaceAlt: '#f5f0ea', border: '#e6ded4',
    text: '#241f1b', textMuted: '#6f675f', textFaint: '#a49a90', accent: '#c65f2e',
    accentSoft: '#f8ece5', success: '#2f7a4f', successSoft: '#e9f4ed', warning: '#a86a16',
    warningSoft: '#fbf1dd', blue: '#3567a8', inverse: '#241f1b', onInverse: '#fff', danger: '#b3261e',
  };
  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/platform/auth/context', () => ({ useSession: () => ({ user: { id: 1 } }) }));
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({}) }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (callback: () => unknown) => {
    require('react').useEffect(callback, []);
  },
}));
jest.mock('@/features/channels/state/context', () => ({
  useChannels: () => ({ channels: mockChannels }),
}));
jest.mock('@/engine/channels/index', () => ({
  getChannelStore: () => ({
    getChannelDigest: async (_userId: number, channelId: string) =>
      channelId === 'ch_design'
        ? { channelId, summary: '2 open tasks, 1 approval waiting' }
        : null,
    refreshChannelDigest: async (_userId: number, channelId: string) =>
      channelId === 'ch_design'
        ? { channelId, summary: '2 open tasks, 1 approval waiting' }
        : null,
  }),
}));

const { AgentChannelsSection } =
  require('@/features/agents/ui/AgentChannelsSection') as typeof import('@/features/agents/ui/AgentChannelsSection');

describe('AgentChannelsSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChannels = [
      { id: 'ch_design', name: 'Design', ownerAgentId: 'research' },
      { id: 'ch_inbox', name: 'Inbox', ownerAgentId: null },
      { id: 'ch_writing', name: 'Writing', ownerAgentId: 'writer' },
    ];
  });

  it('is collapsed by default and expands to owned channels with digests', async () => {
    const view = await render(<AgentChannelsSection agentId="research" />);

    expect(view.getByLabelText('Show 1 channel')).toBeTruthy();
    expect(view.queryByText('#Design')).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Show 1 channel'));
    });

    expect(view.getByText('#Design')).toBeTruthy();
    await waitFor(() =>
      expect(view.getByText('2 open tasks, 1 approval waiting')).toBeTruthy()
    );
    expect(view.queryByText('#Inbox')).toBeNull();
    expect(view.queryByText('#Writing')).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Open #Design'));
    });
    expect(mockPush).toHaveBeenCalledWith('/channels/ch_design');
  });

  it('counts Master-owned channels for the master agent', async () => {
    const view = await render(<AgentChannelsSection agentId="master" />);

    expect(view.getByLabelText('Show 1 channel')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Show 1 channel'));
    });

    expect(view.getByText('#Inbox')).toBeTruthy();
  });
});
