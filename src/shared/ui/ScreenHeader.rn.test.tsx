import { render } from '@testing-library/react-native';
import React from 'react';
import { Pressable, Text } from 'react-native';

import { ScreenHeader } from '@/shared/ui/ScreenHeader';

jest.mock('@/shared/theme/context', () => {
  const colors = { accent: '#f00', text: '#fff', textMuted: '#aaa' };

  return {
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) =>
      factory({ colors }),
  };
});

describe('ScreenHeader', () => {
  it('renders leading and trailing actions around the title', async () => {
    const view = await render(
      <ScreenHeader
        title="Plugins"
        subtitle="Manage extensions"
        left={
          <Pressable accessibilityRole="button" accessibilityLabel="Open menu">
            <Text>Menu</Text>
          </Pressable>
        }
        right={<Text accessibilityLabel="Status">Ready</Text>}
      />
    );

    expect(view.getByText('Plugins')).toBeTruthy();
    expect(view.getByLabelText('Open menu')).toBeTruthy();
    expect(view.getByLabelText('Status')).toBeTruthy();
  });
});
