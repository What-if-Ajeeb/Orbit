/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { FooterSlotActionsSheet } from '@/features/navigation/ui/FooterSlotActionsSheet';
import type { FooterSlot } from '@/features/navigation/ui/footer-navigation';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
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

const pinnedSlot: FooterSlot = {
  index: 1,
  destinationId: 'channel:design',
  label: 'Design',
  icon: 'color-palette-outline',
  available: true,
  channelId: 'design',
};

describe('FooterSlotActionsSheet', () => {
  it('offers Unpin for the long-pressed slot', async () => {
    const onUnpin = jest.fn();
    const view = await render(
      <FooterSlotActionsSheet slot={pinnedSlot} onClose={jest.fn()} onUnpin={onUnpin} />
    );

    expect(view.getByText('Design')).toBeTruthy();
    expect(view.getByText('Pinned channel in slot 2.')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Unpin slot 2'));

    expect(onUnpin).toHaveBeenCalledWith(1);
  });

  it('explains an unavailable channel without hiding Unpin', async () => {
    const view = await render(
      <FooterSlotActionsSheet
        slot={{ ...pinnedSlot, available: false }}
        onClose={jest.fn()}
        onUnpin={jest.fn()}
      />
    );

    expect(view.getByText('This channel is unavailable, but the slot is still yours to clear.')).toBeTruthy();
    expect(view.getByLabelText('Unpin slot 2')).toBeTruthy();
  });

  it('renders nothing without a slot', async () => {
    const view = await render(
      <FooterSlotActionsSheet slot={null} onClose={jest.fn()} onUnpin={jest.fn()} />
    );

    expect(view.toJSON()).toBeNull();
  });
});
