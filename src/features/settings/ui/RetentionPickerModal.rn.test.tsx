/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { RetentionPickerModal } from '@/features/settings/ui/RetentionPickerModal';

jest.mock('lucide-react-native', () => {
  const { View } = require('react-native');
  const Icon = () => <View />;

  return {
    Check: Icon,
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#000',
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f00',
    accentSoft: '#400',
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
  };

  const glass = { border: '#333', fill: '#111' };

  return {
    useAppTheme: () => ({ colors, glass, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors; glass: typeof glass }) => unknown) =>
      factory({ colors, glass }),
  };
});

describe('activity retention picker', () => {
  it('shows the selected window and reports a new choice', async () => {
    const onSelect = jest.fn();

    const view = await render(
      <RetentionPickerModal
        visible
        current={30}
        busy={false}
        onClose={jest.fn()}
        onSelect={onSelect}
      />
    );

    expect(view.getByLabelText('Keep activity for 30 days')).toHaveProp(
      'accessibilityState',
      { selected: true, disabled: false }
    );
    expect(view.getByLabelText('Keep activity for Keep forever')).toHaveProp(
      'accessibilityState',
      { selected: false, disabled: false }
    );

    await fireEvent.press(view.getByLabelText('Keep activity for 90 days'));

    expect(onSelect).toHaveBeenCalledWith(90);
  });

  it('blocks changes while a save is in progress', async () => {
    const onSelect = jest.fn();

    const view = await render(
      <RetentionPickerModal
        visible
        current={7}
        busy
        onClose={jest.fn()}
        onSelect={onSelect}
      />
    );

    await fireEvent.press(view.getByLabelText('Keep activity for Keep forever'));

    expect(onSelect).not.toHaveBeenCalled();
  });
});
