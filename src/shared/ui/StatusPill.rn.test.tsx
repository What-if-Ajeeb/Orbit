/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { render } from '@testing-library/react-native';

import { StatusPill, type StatusTone } from './StatusPill';
import { findTextWithoutFontFamily } from '@/testing/typography-walk';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('@/shared/theme/context', () => {
  const { darkColors, darkGlass } = require('@/shared/theme/theme');
  const theme = { colors: darkColors, glass: darkGlass, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

const TONES: StatusTone[] = ['neutral', 'success', 'warning', 'danger', 'info', 'accent'];

describe('StatusPill', () => {
  it.each(TONES)('renders the %s tone with an explicit font family', async (tone) => {
    const view = await render(<StatusPill label={`${tone} state`} tone={tone} showDot />);

    expect(view.getByLabelText(`${tone} state`)).toBeTruthy();
    expect(findTextWithoutFontFamily(view.toJSON())).toEqual([]);
  });
});
