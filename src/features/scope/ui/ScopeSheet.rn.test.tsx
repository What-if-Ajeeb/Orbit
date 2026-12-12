/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import type { ScopeOption } from '@/features/navigation';
import type { Scope } from '@/engine/channels';

import { ScopeSheet } from './ScopeSheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/theme/context', () => {
  const { darkColors, darkGlass } = require('@/shared/theme/theme');
  const theme = { colors: darkColors, glass: darkGlass, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

const OPTIONS: ScopeOption[] = [
  { id: 'everything', label: 'Everything', kind: 'everything' },
  { id: 'set_marketing', label: 'Marketing', kind: 'set' },
  { id: 'ch_design', label: 'Design', kind: 'channel' },
];

async function renderSheet({
  options = OPTIONS,
  scope = { kind: 'everything' } as Scope,
  notice = null as string | null,
  onSelect = jest.fn(),
  onClose = jest.fn(),
  visible = true,
} = {}) {
  const view = await render(
    <ScopeSheet
      visible={visible}
      onClose={onClose}
      options={options}
      scope={scope}
      notice={notice}
      onSelect={onSelect}
    />
  );

  return { view, onSelect, onClose };
}

describe('ScopeSheet', () => {
  it('lists Everything, every set and every channel', async () => {
    const { view } = await renderSheet();

    expect(view.getByLabelText('Everything, all sets and channels')).toBeTruthy();
    expect(view.getByText('Marketing')).toBeTruthy();
    expect(view.getByText('# Design')).toBeTruthy();
    expect(view.getByText('Sets')).toBeTruthy();
    expect(view.getByText('Channels')).toBeTruthy();
  });

  it('reports the picked scope and lets the caller close the sheet', async () => {
    const { view, onSelect } = await renderSheet();

    await fireEvent.press(view.getByLabelText('Marketing, set'));
    await fireEvent.press(view.getByLabelText('# Design, channel'));
    await fireEvent.press(view.getByLabelText('Everything, all sets and channels'));

    expect(onSelect).toHaveBeenNthCalledWith(1, { kind: 'set', setId: 'set_marketing' });
    expect(onSelect).toHaveBeenNthCalledWith(2, { kind: 'channel', channelId: 'ch_design' });
    expect(onSelect).toHaveBeenNthCalledWith(3, { kind: 'everything' });
  });

  it('marks the current scope as selected', async () => {
    const { view } = await renderSheet({ scope: { kind: 'set', setId: 'set_marketing' } });

    expect(view.getByLabelText('Marketing, set').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(view.getByLabelText('# Design, channel').props.accessibilityState).toMatchObject({
      selected: false,
    });
  });

  it('shows the provider notice when a scope is no longer available', async () => {
    const { view } = await renderSheet({
      notice: 'That set is no longer available. Showing Everything.',
    });

    expect(
      view.getByText('That set is no longer available. Showing Everything.')
    ).toBeTruthy();
  });

  it('renders nothing while hidden', async () => {
    const { view } = await renderSheet({ visible: false });

    expect(view.queryByText('Everything')).toBeNull();
  });

  it('explains an empty workspace instead of an empty list', async () => {
    const { view } = await renderSheet({
      options: [{ id: 'everything', label: 'Everything', kind: 'everything' }],
    });

    expect(
      view.getByText('No sets or channels yet. They appear here once you create them.')
    ).toBeTruthy();
  });
});
