import React from 'react';
import { render } from '@testing-library/react-native';

import { ThinkingIndicator } from './ThinkingIndicator';

jest.mock('@/context/theme', () => {
  const colors = { accent: '#f00', textMuted: '#aaa' };

  return {
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

describe('ThinkingIndicator', () => {
  it('renders one compact, labelled busy state', async () => {
    const view = await render(<ThinkingIndicator />);

    expect(view.getByTestId('thinking-indicator')).toBeTruthy();
    expect(view.getByLabelText('Thinking...')).toBeTruthy();
    expect(view.getByText('Thinking...')).toBeTruthy();
  });

  it('accepts a custom status label', async () => {
    const view = await render(<ThinkingIndicator label="Working..." />);

    expect(view.getByLabelText('Working...')).toBeTruthy();
  });
});
