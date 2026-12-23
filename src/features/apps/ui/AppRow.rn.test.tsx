/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import type { RegisteredApp } from '@/engine/app-connector/types';

import { AppRow } from './AppRow';

jest.setTimeout(30_000);

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: Object.assign(
      () => ReactModule.createElement(require('react-native').View, null, null),
      { glyphMap: new Proxy({}, { has: () => true, get: () => true }) }
    ),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#1E1E1D',
    surfaceAlt: '#262624',
    border: '#333',
    text: '#ECECEA',
    textMuted: '#A19F9A',
    textFaint: '#8E8C87',
    accent: '#D97757',
    accentSoft: '#3a241d',
    warning: '#E8B04A',
  };
  const theme = { colors, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

function app(overrides: Partial<RegisteredApp> = {}): RegisteredApp {
  return {
    packageName: 'com.example.chat',
    appName: 'Example Chat',
    category: 'messaging',
    actions: ['send_message', 'open_url', 'launch'],
    grantedActions: ['open_url', 'launch'],
    aliases: [],
    iconUri: null,
    systemApp: false,
    enabled: true,
    available: true,
    lastSeenAt: 1,
    ...overrides,
  };
}

async function renderRow(overrides: Partial<RegisteredApp> = {}) {
  const onToggle = jest.fn();
  const onGrant = jest.fn();
  const onEditAliases = jest.fn();
  const onTest = jest.fn();

  return {
    onToggle,
    onGrant,
    onEditAliases,
    onTest,
    view: await render(
      <AppRow
        app={app(overrides)}
        onEditAliases={onEditAliases}
        onGrant={onGrant}
        onTest={onTest}
        onToggle={onToggle}
      />
    ),
  };
}

describe('AppRow', () => {
  it('keeps a disconnected app quiet: no badges, no test action', async () => {
    const { view } = await renderRow({ enabled: false });

    expect(view.getByText('Example Chat')).toBeTruthy();
    expect(view.getByText(/Messaging/)).toBeTruthy();
    expect(view.queryByText('Test action')).toBeNull();
    expect(view.queryByLabelText(/send a message/)).toBeNull();
  });

  it('shows capability badges and grants a locked action on tap', async () => {
    const { view, onGrant } = await renderRow();

    const messageBadge = view.getByLabelText('Allow send a message in Example Chat');
    expect(messageBadge.props.accessibilityState).toMatchObject({ checked: false });

    fireEvent.press(messageBadge);
    await waitFor(() => expect(onGrant).toHaveBeenCalledWith('send_message', true));

    const linkBadge = view.getByLabelText('Link is available in Example Chat');
    expect(linkBadge.props.accessibilityState?.checked).toBeUndefined();
  });

  it('toggles the app and opens the test sheet', async () => {
    const { view, onToggle, onTest } = await renderRow();

    fireEvent(view.getByLabelText('Connect Example Chat'), 'valueChange', true);
    await waitFor(() => expect(onToggle).toHaveBeenCalledWith(true));

    fireEvent.press(view.getByText('Test action'));
    await waitFor(() => expect(onTest).toHaveBeenCalledTimes(1));
  });

  it('explains an uninstalled app and disables its switch', async () => {
    const { view } = await renderRow({ available: false });

    expect(view.getByText('Not installed on this phone any more')).toBeTruthy();
    expect(view.getByLabelText('Connect Example Chat').props.disabled).toBe(true);
  });
});
