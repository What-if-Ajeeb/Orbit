/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import type { PluginApprovalRequest } from '@/engine/plugins/approvals';

import { PluginApprovalDialog } from './PluginApprovalHost';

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

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#121212',
    surface: '#1E1E1D',
    surfaceAlt: '#262624',
    border: '#333',
    text: '#ECECEA',
    textMuted: '#A19F9A',
    textFaint: '#8E8C87',
    accent: '#D97757',
    accentSoft: '#3a241d',
    success: '#5FCB8F',
    successSoft: '#173326',
    warning: '#E8B04A',
    warningSoft: '#332a17',
    danger: '#F0707F',
    dangerSoft: '#331a1e',
    inverse: '#ECECEA',
    onInverse: '#121212',
  };
  const theme = { colors, glass: { border: '#333' }, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

function request(overrides: Partial<PluginApprovalRequest> = {}): PluginApprovalRequest {
  return {
    id: 3,
    createdAt: 1,
    expiresAt: Date.now() + 60_000,
    kind: 'install',
    pluginId: 'plugin_acme',
    pluginName: 'Acme Notes',
    pluginVersion: '1.2.0',
    trustLevel: 'community',
    capability: 'notes.sync',
    capabilityLabel: 'Sync your notes',
    reason: 'You asked ORBIT to sync your notes.',
    permissions: ['network.access', 'files.write'],
    sensitivePermissions: ['files.write'],
    dependencies: [],
    requiresSandbox: false,
    requiresUpdate: false,
    steps: ['Verify the package signature', 'Install the plugin'],
    inspection: {
      pluginId: 'plugin_acme',
      pluginName: 'Acme Notes',
      version: '1.2.0',
      publisherId: 'pub_1',
      publisherName: 'Acme',
      publisherVerified: true,
      trustLevel: 'community',
      registry: 'orbit-registry',
      compatible: true,
      minimumOrbitVersion: '1.10.0',
      platformSupport: ['android'],
      entryPointKind: 'declarative',
      dependencies: [],
      sensitivePermissions: ['files.write'],
      requiresSandbox: false,
      warnings: [],
    },
    task: 'Sync my notes',
    conversationId: 12,
    ...overrides,
  } as PluginApprovalRequest;
}

async function renderDialog(overrides: Partial<PluginApprovalRequest> = {}) {
  const onAllow = jest.fn();
  const onDeny = jest.fn();
  const view = await render(
    <PluginApprovalDialog
      busy={null}
      onAllow={onAllow}
      onDeny={onDeny}
      request={request(overrides)}
    />
  );

  return { view, onAllow, onDeny };
}

describe('PluginApprovalDialog', () => {
  it('shows what will happen and which access is requested', async () => {
    const { view } = await renderDialog();

    expect(view.getByText('Acme Notes')).toBeTruthy();
    expect(view.getByText('Community plugin')).toBeTruthy();
    expect(view.getByText('You asked ORBIT to sync your notes.')).toBeTruthy();
    expect(view.getByText('Network access')).toBeTruthy();
    expect(view.getByText('Write files')).toBeTruthy();
    expect(
      view.getByText('Installs on this device and grants only the permissions listed below.')
    ).toBeTruthy();
    expect(view.getByText('Sensitive access is granted only if you allow it now.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Install plugin' })).toBeTruthy();
    expect(view.getByRole('button', { name: 'Deny' })).toBeTruthy();

    // Publisher, registry and request ids stay out of the main decision.
    expect(view.queryByText(/orbit-registry/)).toBeNull();
    expect(view.queryByText(/#3/)).toBeNull();
  });

  it('keeps the technical inspection one tap away', async () => {
    const { view } = await renderDialog();

    fireEvent.press(view.getByLabelText('Show details'));

    expect(await view.findByText(/Acme \(verified\)/)).toBeTruthy();
    expect(view.getByText(/orbit-registry/)).toBeTruthy();
    expect(view.getByText(/Verify the package signature/)).toBeTruthy();
    expect(view.getByLabelText('Hide details')).toBeTruthy();
  });

  it('names the allow action and never calls it on deny', async () => {
    const allow = await renderDialog();
    fireEvent.press(allow.view.getByRole('button', { name: 'Install plugin' }));
    await waitFor(() => expect(allow.onAllow).toHaveBeenCalledTimes(1));
    expect(allow.onDeny).not.toHaveBeenCalled();

    const deny = await renderDialog();
    fireEvent.press(deny.view.getByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(deny.onDeny).toHaveBeenCalledTimes(1));
    expect(deny.onAllow).not.toHaveBeenCalled();
  });
});
