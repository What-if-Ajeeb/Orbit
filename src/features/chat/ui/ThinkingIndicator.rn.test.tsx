import React from 'react';
import { act, render } from '@testing-library/react-native';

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
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders one compact, labelled busy state without a logo or name', async () => {
    const view = await render(<ThinkingIndicator />);

    expect(view.getByTestId('thinking-indicator')).toBeTruthy();
    expect(view.getByLabelText('Working on it…')).toBeTruthy();
    expect(view.queryByText('ORBIT')).toBeNull();
    expect(view.queryByText('Working on it…')).toBeNull();
  });

  it('reveals the friendly step text after about three seconds', async () => {
    const view = await render(<ThinkingIndicator label="Searching the web" />);

    expect(view.queryByText('Searching the web')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(2999);
    });
    expect(view.queryByText('Searching the web')).toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(view.getByText('Searching the web')).toBeTruthy();
  });
});
