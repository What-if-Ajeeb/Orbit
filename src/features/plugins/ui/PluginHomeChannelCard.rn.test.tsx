/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

jest.setTimeout(30_000);

const mockNavigate = jest.fn();
const mockCreateChannelForPlugin = jest.fn(async () => ({ id: 'ch_ci' }));
let mockBoundChannels: { id: string; name: string; pluginId: string }[] = [];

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
  const glass = { border: '#333', fillSoft: '#111' };
  return {
    useAppTheme: () => ({ colors, glass, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors; glass: typeof glass }) => unknown) =>
      factory({ colors, glass }),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ pluginId: 'ci.plugin' }),
  router: { navigate: (...args: unknown[]) => mockNavigate(...args), push: jest.fn(), back: jest.fn() },
}));

jest.mock('@/shared/shell/sidebar-context', () => ({ useSidebar: () => ({ open: jest.fn() }) }));
jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: { id: 'u1', name: 'Test User' } }),
}));
jest.mock('@/features/navigation/ui/SidebarButton', () => ({ SidebarButton: () => null }));
jest.mock('@/features/plugins/ui/PluginSettingsForm', () => ({
  PluginSettingsForm: () => null,
}));
jest.mock('@/features/channels/state/context', () => ({
  useChannels: () => ({
    channels: mockBoundChannels,
    createChannelForPlugin: (...args: unknown[]) =>
      (mockCreateChannelForPlugin as (...a: unknown[]) => unknown)(...args),
  }),
}));
jest.mock('@/features/plugins/state/context', () => ({
  usePluginSnapshot: () => ({
    summaries: [
      {
        manifest: {
          pluginId: 'ci.plugin',
          name: 'CI Bot',
          description: 'Reports builds.',
          version: '1.0.0',
          routes: [],
          toolbarActions: [],
          contextActions: [],
          dashboardWidgets: [],
          settingsSchema: [],
          permissions: [],
          events: { listens: [], emits: [] },
          entryPoint: { kind: 'declarative', screen: 'plugin-home' },
        },
        status: 'running',
        trustLevel: 'local',
      },
    ],
    navigation: [],
  }),
  usePluginPlatform: () => ({
    permissions: { has: () => false },
    events: { emit: jest.fn() },
  }),
}));

// This test intentionally exercises the real route wrapper.
// eslint-disable-next-line import/no-restricted-paths
const PluginHomeScreen = require('@/app/(app)/plugin/[pluginId]').default as typeof import('@/app/(app)/plugin/[pluginId]').default;

describe('PluginHomeScreen channel card', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBoundChannels = [];
    mockCreateChannelForPlugin.mockResolvedValue({ id: 'ch_ci' });
  });

  it('adds the plugin as a channel and opens it', async () => {
    const view = await render(<PluginHomeScreen />);

    const button = view.getByLabelText('Add CI Bot as a channel');
    expect(view.getByText('Add as channel')).toBeTruthy();

    await act(async () => {
      fireEvent.press(button);
    });

    expect(mockCreateChannelForPlugin).toHaveBeenCalledWith('ci.plugin', 'CI Bot');
    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_ci');
  });

  it('opens the already-bound channel instead of creating another', async () => {
    mockBoundChannels = [{ id: 'ch_1', name: 'CI', pluginId: 'ci.plugin' }];
    mockCreateChannelForPlugin.mockResolvedValue({ id: 'ch_1' });

    const view = await render(<PluginHomeScreen />);

    const button = view.getByLabelText('Open #CI channel');
    expect(view.getByText('Open channel')).toBeTruthy();

    await act(async () => {
      fireEvent.press(button);
    });

    expect(mockCreateChannelForPlugin).toHaveBeenCalledWith('ci.plugin', 'CI Bot');
    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_1');
  });
});
