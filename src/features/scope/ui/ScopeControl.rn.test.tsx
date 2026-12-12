/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import type { ScopeOption } from '@/features/navigation';
import type { Scope } from '@/engine/channels';

import { ScopeControl } from './ScopeControl';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mockScope: Scope = { kind: 'everything' };
let mockNotice: string | null = null;
let mockChannels: { id: string; setId: string | null }[] = [];
const mockSetScope = jest.fn((next: Scope) => {
  mockScope = next;
});

const OPTIONS: ScopeOption[] = [
  { id: 'everything', label: 'Everything', kind: 'everything' },
  { id: 'set_marketing', label: 'Marketing', kind: 'set' },
  { id: 'ch_design', label: 'Design', kind: 'channel' },
];

function mockScopeLabel(scope: Scope): string {
  if (scope.kind === 'set') {
    return OPTIONS.find((option) => option.id === scope.setId)?.label ?? 'Everything';
  }

  if (scope.kind === 'channel') {
    return OPTIONS.find((option) => option.id === scope.channelId)?.label ?? 'Everything';
  }

  return 'Everything';
}

jest.mock('@/features/navigation', () => ({
  useScope: () => ({
    scope: mockScope,
    setScope: (next: Scope) => {
      mockSetScope(next);
    },
    label: mockScopeLabel(mockScope),
    options: OPTIONS,
    notice: mockNotice,
  }),
}));

jest.mock('@/features/channels', () => ({
  useChannels: () => ({ channels: mockChannels }),
}));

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

describe('ScopeControl', () => {
  beforeEach(() => {
    mockScope = { kind: 'everything' };
    mockNotice = null;
    mockChannels = [];
    mockSetScope.mockClear();
  });

  it('shows the current label and opens the sheet', async () => {
    const view = await render(<ScopeControl />);

    expect(view.getByText('Everything')).toBeTruthy();
    expect(view.queryByText('Scope')).toBeNull();

    await fireEvent.press(view.getByLabelText('Scope: Everything, change'));

    expect(view.getByText('Scope')).toBeTruthy();
    expect(view.getByText('Marketing')).toBeTruthy();
  });

  it('selects a scope through the provider and closes the sheet', async () => {
    const view = await render(<ScopeControl />);

    await fireEvent.press(view.getByLabelText('Scope: Everything, change'));
    await fireEvent.press(view.getByLabelText('Marketing, set'));

    expect(mockSetScope).toHaveBeenCalledWith({ kind: 'set', setId: 'set_marketing' });
    expect(view.queryByText('Scope')).toBeNull();
  });

  it('shows the provider notice inside the sheet', async () => {
    mockNotice = 'That channel is no longer available. Showing Everything.';
    const view = await render(<ScopeControl />);

    await fireEvent.press(view.getByLabelText('Scope: Everything, change'));

    expect(
      view.getByText('That channel is no longer available. Showing Everything.')
    ).toBeTruthy();
  });

  it('formats a channel scope as # name with its set', async () => {
    mockScope = { kind: 'channel', channelId: 'ch_design' };
    mockChannels = [{ id: 'ch_design', setId: 'set_marketing' }];

    const view = await render(<ScopeControl />);

    expect(view.getByText('# Design · Marketing')).toBeTruthy();
  });

  it('formats a channel scope without a set as # name', async () => {
    mockScope = { kind: 'channel', channelId: 'ch_design' };

    const view = await render(<ScopeControl />);

    expect(view.getByText('# Design')).toBeTruthy();
  });
});
