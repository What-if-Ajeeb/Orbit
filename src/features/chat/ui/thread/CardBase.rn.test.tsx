/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { View } from 'react-native';
import { render } from '@testing-library/react-native';

import { AppText } from '@/shared/ui/AppText';

import { CardBase } from './CardBase';

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#111',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    accent: '#f80',
    accentSoft: '#421',
    success: '#0f0',
    successSoft: '#040',
    danger: '#f00',
    dangerSoft: '#400',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

describe('CardBase', () => {
  it('renders a header, content and footer', async () => {
    const view = await render(
      <CardBase
        header={{ icon: 'document-text-outline', title: 'Q3 report', subtitle: 'Updated' }}
        footer={<AppText>Send</AppText>}
        testID="card"
      >
        <View testID="card-content" />
      </CardBase>
    );

    expect(view.getByText('Q3 report')).toBeTruthy();
    expect(view.getByText('Updated')).toBeTruthy();
    expect(view.getByText('Send')).toBeTruthy();
    expect(view.getByTestId('card-content')).toBeTruthy();
  });

  it.each(['default', 'approval', 'result', 'error'] as const)(
    'renders the %s variant',
    async (variant) => {
      const view = await render(
        <CardBase variant={variant} testID={`card-${variant}`}>
          <View />
        </CardBase>
      );

      expect(view.getByTestId(`card-${variant}`)).toBeTruthy();
    }
  );
});
