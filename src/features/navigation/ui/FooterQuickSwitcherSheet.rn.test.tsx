/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { FooterQuickSwitcherSheet } from '@/features/navigation/ui/FooterQuickSwitcherSheet';
import type { FooterQuickSwitchOption } from '@/features/navigation/ui/footer-navigation';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, {
      glyphMap: {
        'globe-outline': true,
        'chatbubbles-outline': true,
        'albums-outline': true,
        'pin-outline': true,
        checkmark: true,
        close: true,
      },
    }),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

jest.mock('@/shared/theme/context', () => {
  const { darkColors, darkGlass } = require('@/shared/theme/theme');
  const theme = { colors: darkColors, glass: darkGlass, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

const options: FooterQuickSwitchOption[] = [
  { id: 'everything', label: 'Everything', kind: 'everything' },
  { id: 'design', label: 'Design', kind: 'channel' },
  { id: 'research', label: 'Research', kind: 'channel' },
  { id: 'work', label: 'Work', kind: 'set' },
];

describe('FooterQuickSwitcherSheet', () => {
  it('groups Everything, channels and sets', async () => {
    const view = await render(
      <FooterQuickSwitcherSheet
        visible
        options={options}
        scope={{ kind: 'everything' }}
        onClose={jest.fn()}
        onSelect={jest.fn()}
      />
    );

    expect(view.getByLabelText('Everything, all sets and channels')).toBeTruthy();
    expect(view.getByText('# Design')).toBeTruthy();
    expect(view.getByText('# Research')).toBeTruthy();
    expect(view.getByText('Work')).toBeTruthy();
    expect(view.getByText('Recent channels')).toBeTruthy();
    expect(view.getByText('Sets')).toBeTruthy();
  });

  it('reports the selected option and marks the current scope', async () => {
    const onSelect = jest.fn();
    const view = await render(
      <FooterQuickSwitcherSheet
        visible
        options={options}
        scope={{ kind: 'channel', channelId: 'design' }}
        onClose={jest.fn()}
        onSelect={onSelect}
      />
    );

    expect(view.getByLabelText('Design, channel').props.accessibilityState).toMatchObject({
      selected: true,
    });

    await fireEvent.press(view.getByLabelText('Work, set'));

    expect(onSelect).toHaveBeenCalledWith({ id: 'work', label: 'Work', kind: 'set' });
  });

  it('long-presses a channel to pin it', async () => {
    const onPinChannel = jest.fn();
    const view = await render(
      <FooterQuickSwitcherSheet
        visible
        options={options}
        scope={{ kind: 'everything' }}
        onClose={jest.fn()}
        onSelect={jest.fn()}
        onPinChannel={onPinChannel}
      />
    );

    await fireEvent(view.getByLabelText('Design, channel'), 'longPress');

    expect(onPinChannel).toHaveBeenCalledWith('design', 'Design');
  });

  it('explains an empty workspace', async () => {
    const view = await render(
      <FooterQuickSwitcherSheet
        visible
        options={[]}
        scope={{ kind: 'everything' }}
        onClose={jest.fn()}
        onSelect={jest.fn()}
      />
    );

    expect(
      view.getByText('No sets or channels yet. They appear here once you create them.')
    ).toBeTruthy();
  });
});
