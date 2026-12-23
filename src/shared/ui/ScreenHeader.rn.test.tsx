import { render } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { ScreenHeader } from '@/shared/ui/ScreenHeader';

jest.mock('@/shared/theme/context', () => {
  const colors = { accent: '#f00', text: '#fff', textMuted: '#aaa' };

  return {
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) =>
      factory({ colors }),
  };
});

describe('ScreenHeader', () => {
  it('renders the page title with an optional trailing action', async () => {
    const view = await render(
      <ScreenHeader
        eyebrow="WORKSPACE"
        title="Plugins"
        subtitle="Manage extensions"
        right={<Text accessibilityLabel="Status">Ready</Text>}
      />
    );

    expect(view.getByText('WORKSPACE')).toBeTruthy();
    expect(view.getByText('Plugins')).toBeTruthy();
    expect(view.getByText('Manage extensions')).toBeTruthy();
    expect(view.getByLabelText('Status')).toBeTruthy();
  });
});
