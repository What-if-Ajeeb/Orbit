/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { FooterReplaceSheet } from '@/features/navigation/ui/FooterReplaceSheet';
import type { FooterSlot } from '@/features/navigation/ui/footer-navigation';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, {
      glyphMap: { 'chatbubbles-outline': true, 'checkbox-outline': true, 'flash-outline': true },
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

const slots: FooterSlot[] = [
  { index: 0, destinationId: 'chat', label: 'Chat', icon: 'chatbubbles-outline', available: true },
  { index: 1, destinationId: 'tasks', label: 'Tasks', icon: 'checkbox-outline', available: true },
  { index: 2, destinationId: 'make', label: 'Make', icon: 'flash-outline', available: true },
];

describe('FooterReplaceSheet', () => {
  it('lists the three slots and reports the replaced index', async () => {
    const onSelect = jest.fn();
    const view = await render(
      <FooterReplaceSheet
        visible
        channelName="Design"
        slots={slots}
        onClose={jest.fn()}
        onSelect={onSelect}
      />
    );

    expect(view.getByText('Replace which one?')).toBeTruthy();
    expect(view.getByText('Pin Design to the footer. Pick the slot it should replace.')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Pin Design to slot 2, replacing Tasks'));

    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it('renders nothing while hidden', async () => {
    const view = await render(
      <FooterReplaceSheet
        visible={false}
        channelName="Design"
        slots={slots}
        onClose={jest.fn()}
        onSelect={jest.fn()}
      />
    );

    expect(view.queryByText('Replace which one?')).toBeNull();
  });
});
