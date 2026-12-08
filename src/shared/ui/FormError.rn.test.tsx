/* eslint-disable @typescript-eslint/no-require-imports */
import { render } from '@testing-library/react-native';
import React from 'react';
import { Pressable, Text } from 'react-native';

import { FormError } from '@/shared/ui/FormError';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, { glyphMap: {} }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = { danger: '#f00', dangerSoft: '#400' };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) =>
      factory({ colors }),
  };
});

describe('FormError', () => {
  it('renders an inline action next to the dismiss control', async () => {
    const view = await render(
      <FormError
        message="Couldn't save this message. Try again."
        action={
          <Pressable accessibilityRole="button" onPress={() => {}}>
            <Text>Retry</Text>
          </Pressable>
        }
        onDismiss={() => {}}
      />
    );

    expect(view.getByText('Retry')).toBeTruthy();
    expect(view.getByLabelText('Dismiss message')).toBeTruthy();
  });
});
