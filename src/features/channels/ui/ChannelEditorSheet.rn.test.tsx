/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { ChannelEditorSheet } from '@/features/channels/ui/ChannelEditorSheet';
import type { Channel } from '@/engine/channels/index';

jest.setTimeout(30_000);

let mockChannels: Pick<Channel, 'id' | 'name'>[] = [];
let mockSets: { id: string; name: string }[] = [];

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(require('react-native').View, null, null),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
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
    sets: mockSets,
  }),
}));

jest.mock('@/features/channels/ui/useChannelPlugins', () => ({
  pluginIcon: () => 'person-outline',
  useChannelPlugins: () => [
    { id: 'mail', name: 'Mail', icon: 'mail-outline' },
    { id: 'calendar', name: 'Calendar', icon: 'calendar-outline' },
    {
      id: 'mcp.server.github',
      name: 'GitHub MCP',
      icon: 'extension-puzzle-outline',
    },
  ],
}));

function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'ch_1',
    userId: 1,
    name: 'Inbox',
    icon: null,
    purpose: null,
    pluginId: null,
    ownerAgentId: null,
    onlyBoundPluginTools: false,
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

async function renderSheet(
  props: Partial<React.ComponentProps<typeof ChannelEditorSheet>> = {}
) {
  const onSubmit = jest.fn(async () => undefined);
  const onClose = jest.fn();
  const view = await render(
    <ChannelEditorSheet
      visible
      mode="create"
      onClose={onClose}
      onSubmit={onSubmit}
      {...props}
    />
  );

  return { view, onSubmit, onClose };
}

async function type(
  target: Parameters<typeof fireEvent.changeText>[0],
  text: string
) {
  await act(async () => {
    await fireEvent.changeText(target, text);
  });
}

async function press(target: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    await fireEvent.press(target);
  });
}

describe('ChannelEditorSheet', () => {
  beforeEach(() => {
    mockChannels = [];
    mockSets = [];
  });

  it('keeps Create disabled until the name is valid, then submits it', async () => {
    const { view, onSubmit, onClose } = await renderSheet();

    expect(view.getByLabelText('Create channel').props.accessibilityState.disabled).toBe(
      true
    );

    await type(view.getByLabelText('Channel name'), '  Inbox  ');

    expect(view.getByLabelText('Create channel').props.accessibilityState.disabled).toBe(
      false
    );

    await press(view.getByLabelText('Create channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Inbox',
        icon: null,
        purpose: null,
        pluginId: null,
        ownerAgentId: null,
        onlyBoundPluginTools: false,
        setId: null,
      });
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('sends the selected icon, trimmed purpose, and plugin', async () => {
    const { view, onSubmit } = await renderSheet();

    await type(view.getByLabelText('Channel name'), 'Rocket');
    await press(view.getByLabelText('Change channel icon'));
    await press(view.getByLabelText('Use rocket icon'));
    await type(
      view.getByLabelText('Channel purpose'),
      '  Track launch notes.  '
    );
    await press(view.getByLabelText('More channel options'));
    await press(view.getByLabelText('Connect to Mail'));
    await press(view.getByLabelText('Create channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Rocket',
        icon: 'rocket-outline',
        purpose: 'Track launch notes.',
        pluginId: 'mail',
        ownerAgentId: null,
        onlyBoundPluginTools: false,
        setId: null,
      });
    });
  });

  it('submits the chosen set from the Set picker', async () => {
    mockSets = [
      { id: 'cs_work', name: 'Work' },
      { id: 'cs_personal', name: 'Personal' },
    ];

    const { view, onSubmit } = await renderSheet();

    await type(view.getByLabelText('Channel name'), 'Grouped');
    expect(view.getByLabelText('No set').props.accessibilityState.selected).toBe(true);

    await press(view.getByLabelText('Set Work'));
    await press(view.getByLabelText('Create channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Grouped',
        icon: null,
        purpose: null,
        pluginId: null,
        ownerAgentId: null,
        onlyBoundPluginTools: false,
        setId: 'cs_work',
      });
    });
  });

  it('prefills the set of an existing channel', async () => {
    mockSets = [{ id: 'cs_work', name: 'Work' }];

    const { view, onSubmit } = await renderSheet({
      mode: 'edit',
      channel: channel({ name: 'Grouped', setId: 'cs_work' }),
    });

    expect(view.getByLabelText('Set Work').props.accessibilityState.selected).toBe(true);

    await press(view.getByLabelText('Save channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ setId: 'cs_work' })
      );
    });
  });

  it('shows the strict-tools toggle only with a plugin and submits it', async () => {
    const { view, onSubmit } = await renderSheet();

    await type(view.getByLabelText('Channel name'), 'Strict mail');
    await press(view.getByLabelText('More channel options'));
    expect(view.queryByLabelText("Only this plugin's tools")).toBeNull();

    await press(view.getByLabelText('Connect to Mail'));
    const toggle = view.getByLabelText("Only this plugin's tools");
    expect(toggle.props.value).toBe(false);

    await act(async () => {
      fireEvent(toggle, 'onValueChange', true);
    });
    expect(view.getByLabelText("Only this plugin's tools").props.value).toBe(true);

    await press(view.getByLabelText('Create channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Strict mail',
        icon: null,
        purpose: null,
        pluginId: 'mail',
        ownerAgentId: null,
        onlyBoundPluginTools: true,
        setId: null,
      });
    });
  });

  it('blocks a name that already exists, ignoring case', async () => {
    mockChannels = [{ id: 'ch_other', name: 'Inbox' }];

    const { view } = await renderSheet();

    await type(view.getByLabelText('Channel name'), 'inbox');

    expect(view.getByLabelText('Create channel').props.accessibilityState.disabled).toBe(
      true
    );
    expect(view.getByText(/already exists/)).toBeTruthy();
    expect(view.queryByText('Create')).toBeTruthy();
  });

  it('prefills an existing channel and saves partial edits', async () => {
    const existing = channel({
      name: 'Mail',
      icon: 'mail-outline',
      purpose: 'Triage the shared inbox.',
      pluginId: 'mail',
    });

    const { view, onSubmit } = await renderSheet({
      mode: 'edit',
      channel: existing,
    });

    expect(view.getByText('Edit channel')).toBeTruthy();
    expect(view.getByDisplayValue('Mail')).toBeTruthy();
    expect(view.getByDisplayValue('Triage the shared inbox.')).toBeTruthy();

    await type(view.getByDisplayValue('Triage the shared inbox.'), '');
    await press(view.getByText('Save'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Mail',
        icon: 'mail-outline',
        purpose: null,
        pluginId: 'mail',
        ownerAgentId: null,
        onlyBoundPluginTools: false,
        setId: null,
      });
    });
  });

  it('prefills the strict-tools toggle for a bound channel', async () => {
    const existing = channel({
      name: 'Mail strict',
      pluginId: 'mail',
      onlyBoundPluginTools: true,
    });

    const { view, onSubmit } = await renderSheet({ mode: 'edit', channel: existing });

    await press(view.getByLabelText('Save channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Mail strict',
        icon: null,
        purpose: null,
        pluginId: 'mail',
        ownerAgentId: null,
        onlyBoundPluginTools: true,
        setId: null,
      });
    });
  });

  it('connects to an agent through the one picker and defaults to none', async () => {
    const { view, onSubmit } = await renderSheet();

    await type(view.getByLabelText('Channel name'), 'Owned');
    await press(view.getByLabelText('More channel options'));
    expect(
      view.getByLabelText('Connect to nothing').props.accessibilityState.selected
    ).toBe(true);

    await press(view.getByLabelText('Connect to Research Agent'));
    await press(view.getByLabelText('Create channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Owned',
        icon: null,
        purpose: null,
        pluginId: null,
        ownerAgentId: 'research',
        onlyBoundPluginTools: false,
        setId: null,
      });
    });
  });

  it('picking a plugin clears the connected agent', async () => {
    const existing = channel({ name: 'Owned', ownerAgentId: 'research' });

    const { view, onSubmit } = await renderSheet({ mode: 'edit', channel: existing });

    await press(view.getByLabelText('Change connection, connected to Research Agent'));
    expect(
      view.getByLabelText('Connect to Research Agent').props.accessibilityState.selected
    ).toBe(true);

    await press(view.getByLabelText('Connect to Mail'));
    await press(view.getByLabelText('Save channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Owned',
        icon: null,
        purpose: null,
        pluginId: 'mail',
        ownerAgentId: null,
        onlyBoundPluginTools: false,
        setId: null,
      });
    });
  });

  it('connects an MCP server through the plugin column', async () => {
    const { view, onSubmit } = await renderSheet();

    await type(view.getByLabelText('Channel name'), 'MCP');
    await press(view.getByLabelText('More channel options'));
    await press(view.getByLabelText('Connect to GitHub MCP'));
    await press(view.getByLabelText('Create channel'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'MCP',
        icon: null,
        purpose: null,
        pluginId: 'mcp.server.github',
        ownerAgentId: null,
        onlyBoundPluginTools: false,
        setId: null,
      });
    });
  });
});
