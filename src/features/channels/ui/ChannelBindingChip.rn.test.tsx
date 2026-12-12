/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { ChannelBindingChip } from '@/features/channels/ui/ChannelBindingChip';
import {
  channelBindingFor,
  type ChannelBinding,
} from '@/features/channels/ui/channelBinding';
import type { ChannelPluginOption } from '@/features/channels/ui/useChannelPlugins';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');

  return {
    __esModule: true,
    default: ({ name }: { name: string }) =>
      ReactModule.createElement(Text, null, `icon:${name}`),
  };
});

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
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) =>
      factory({ colors }),
  };
});

jest.mock('@/features/channels/ui/useChannelPlugins', () => ({
  pluginIcon: (name: string | null | undefined) => name ?? 'extension-puzzle-outline',
  useChannelPlugins: () => [],
}));

const PLUGINS: ChannelPluginOption[] = [
  { id: 'mail', name: 'Mail', icon: 'mail-outline' },
  {
    id: 'mcp.server.github',
    name: 'GitHub MCP',
    icon: 'server-outline',
  },
];

function binding(
  channel: { ownerAgentId?: string | null; pluginId?: string | null },
  plugins: ChannelPluginOption[] = PLUGINS
): ChannelBinding | null {
  return channelBindingFor(channel, plugins);
}

describe('ChannelBindingChip', () => {
  it('renders the connected agent', async () => {
    const view = await render(
      <ChannelBindingChip binding={binding({ ownerAgentId: 'research' })} />
    );

    expect(view.getByText('Research Agent')).toBeTruthy();
    expect(view.getByLabelText('Connected to Research Agent')).toBeTruthy();
  });

  it('renders the connected plugin', async () => {
    const view = await render(
      <ChannelBindingChip binding={binding({ pluginId: 'mail' })} />
    );

    expect(view.getByText('Mail')).toBeTruthy();
    expect(view.getByText('icon:mail-outline')).toBeTruthy();
    expect(view.getByLabelText('Connected to Mail')).toBeTruthy();
  });

  it('renders the connected MCP server', async () => {
    const view = await render(
      <ChannelBindingChip binding={binding({ pluginId: 'mcp.server.github' })} />
    );

    expect(view.getByText('GitHub MCP')).toBeTruthy();
    expect(view.getByText('icon:server-outline')).toBeTruthy();
    expect(view.getByLabelText('Connected to GitHub MCP')).toBeTruthy();
  });

  it('renders nothing when the channel is unbound', async () => {
    const view = await render(<ChannelBindingChip binding={binding({})} />);

    expect(view.toJSON()).toBeNull();
  });

  it('announces a change action when pressable', async () => {
    const onPress = jest.fn();
    const view = await render(
      <ChannelBindingChip
        binding={binding({ pluginId: 'mail' })}
        onPress={onPress}
        pressHint="Change connection"
      />
    );

    fireEvent.press(view.getByLabelText('Connected to Mail'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
