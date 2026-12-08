import React from 'react';
import { render } from '@testing-library/react-native';

import { ThinkingIndicator } from '@/features/chat/ui/ThinkingIndicator';

jest.mock('@/shared/theme/context', () => {
  const colors = {
    accent: '#f00',
    textMuted: '#aaa',
    textFaint: '#777',
    text: '#fff',
    background: '#000',
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    accentMuted: '#440000',
    accentSoft: '#331100',
  };

  return {
    useAppTheme: () => ({ colors, scheme: 'dark' }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/shared/hooks/useReducedMotion', () => ({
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

  it('shows the real status line only when one exists', async () => {
    const withStatus = await render(
      <ThinkingIndicator label="Thinking..." status="Searching the web" />
    );
    expect(withStatus.getByText('Searching the web')).toBeTruthy();
    expect(withStatus.getByText('ORBIT')).toBeTruthy();

    const withoutStatus = await render(<ThinkingIndicator />);
    expect(withoutStatus.queryByText('Searching the web')).toBeNull();
  });
});
