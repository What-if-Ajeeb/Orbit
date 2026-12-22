/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import type { PermissionRequestRecord } from '@/engine/permissions/types';

import { PermissionDialog } from './PermissionDialog';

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
    blue: '#5B9BFF',
  };
  const theme = { colors, glass: { border: '#333' }, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

function request(
  overrides: Partial<PermissionRequestRecord> = {}
): PermissionRequestRecord {
  return {
    id: 'perm_1',
    userId: 1,
    agentId: 'agent_1',
    agentName: 'Orbit',
    agentRole: 'master',
    category: 'file_write',
    risk: 'medium',
    toolName: 'file_write',
    projectId: 'orbit-workspace',
    projectLabel: 'Orbit workspace',
    conversationId: 7,
    title: 'Write the summary file?',
    summary: 'ORBIT wants to save the summary you asked for.',
    actions: ['Create notes/summary.md', 'Write 120 characters'],
    target: { kind: 'file', label: 'notes/summary.md' },
    reason: 'You asked for a written summary.',
    commandPreview: null,
    scopeKey: 'scope-1',
    resourceKey: 'res-1',
    fingerprint: 'fp-1',
    freshConfirmation: false,
    reversible: true,
    external: false,
    allowAlways: true,
    status: 'pending',
    resolution: null,
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
    resolvedAt: null,
    metadata: { policyDecision: 'allow' },
    ...overrides,
  };
}

async function renderDialog(overrides: Partial<PermissionRequestRecord> = {}) {
  const onResolve = jest.fn();
  const onCancel = jest.fn();
  const view = await render(
    <PermissionDialog
      busy={null}
      error={null}
      onCancel={onCancel}
      onResolve={onResolve}
      queued={1}
      request={request(overrides)}
    />
  );

  return { view, onResolve, onCancel };
}

describe('PermissionDialog', () => {
  it('shows the decision, the effect and the impact before any technical detail', async () => {
    const { view } = await renderDialog();

    expect(view.getByText('Write the summary file?')).toBeTruthy();
    expect(view.getByText('ORBIT wants to save the summary you asked for.')).toBeTruthy();
    expect(view.getByText('Changes data on this device')).toBeTruthy();
    expect(view.getByText('Can be undone')).toBeTruthy();
    expect(view.getByText('Create notes/summary.md')).toBeTruthy();
    expect(view.getByText('You asked for a written summary.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Allow once' })).toBeTruthy();
    expect(view.getByRole('button', { name: 'Deny' })).toBeTruthy();

    // Technical context stays collapsed.
    expect(view.queryByText('scope-1')).toBeNull();
  });

  it('resolves a denial and never resolves an allow', async () => {
    const { view, onResolve, onCancel } = await renderDialog();

    fireEvent.press(view.getByRole('button', { name: 'Deny' }));

    await waitFor(() => expect(onResolve).toHaveBeenCalledWith('deny'));
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('offers Always allow when the policy permits saving', async () => {
    const savable = await renderDialog();

    fireEvent.press(savable.view.getByText('Always allow for this exact action'));

    await waitFor(() => expect(savable.onResolve).toHaveBeenCalledWith('always_allow'));
  });

  it('hides Always allow and explains why when the request must ask again', async () => {
    const locked = await renderDialog({ risk: 'high' });

    expect(locked.view.queryByText('Always allow for this exact action')).toBeNull();
    expect(
      locked.view.getByText(
        'Always allow is not available here. This request asks every time.'
      )
    ).toBeTruthy();
  });

  it('opens details on demand with scope, reason and the remaining choices', async () => {
    const { view } = await renderDialog();

    fireEvent.press(view.getByLabelText('Show details'));

    expect(await view.findByText('You asked for a written summary.')).toBeTruthy();
    expect(view.getByText('scope-1')).toBeTruthy();
    expect(view.getByText('Keep asking every time')).toBeTruthy();
    expect(view.getByText('Never allow this again')).toBeTruthy();
    expect(view.getByLabelText('Hide details')).toBeTruthy();
  });

  it('marks external effects as leaving the device', async () => {
    const { view } = await renderDialog({ category: 'external_api', external: true, reversible: false });

    expect(view.getByText('Sends data to an outside service')).toBeTruthy();
    expect(view.getByText('Outside ORBIT: may not be undoable')).toBeTruthy();
  });
});
