/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { findTextWithoutFontFamily } from '@/testing/typography-walk';

import { ScopePill } from './ScopePill';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

let mockLight = false;

jest.mock('@/shared/theme/context', () => {
  const values = require('@/shared/theme/theme');

  return {
    useAppTheme: () => {
      const colors = mockLight ? values.lightColors : values.darkColors;
      const glass = mockLight ? values.lightGlass : values.darkGlass;

      return { colors, glass, isLight: mockLight };
    },
    useStyles: (factory: (value: unknown) => unknown) => {
      const colors = mockLight ? values.lightColors : values.darkColors;
      const glass = mockLight ? values.lightGlass : values.darkGlass;

      return factory({ colors, glass, isLight: mockLight });
    },
  };
});

describe('ScopePill', () => {
  it('renders the scope label and opens the picker on press', async () => {
    const onPress = jest.fn();
    const view = await render(<ScopePill label="Marketing" kind="channel" onPress={onPress} />);

    expect(view.getByText('Marketing')).toBeTruthy();

    await fireEvent.press(view.getByLabelText('Scope: Marketing, change'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'keeps a 44dp touch target and an explicit font family (light: %s)',
    async (light) => {
      mockLight = light;
      const view = await render(
        <ScopePill label="Everything" kind="everything" onPress={() => undefined} />
      );
      const pill = view.getByLabelText('Scope: Everything, change');

      expect(pill).toHaveStyle({ minHeight: 44 });
      expect(findTextWithoutFontFamily(view.toJSON())).toEqual([]);
      mockLight = false;
    }
  );

  it('announces a channel scope with its hash', async () => {
    const view = await render(
      <ScopePill label="# Design" kind="channel" onPress={() => undefined} />
    );

    expect(view.getByLabelText('Scope: # Design, change')).toBeTruthy();
  });
});
