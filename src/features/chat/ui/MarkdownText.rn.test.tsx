/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { MarkdownText } from '@/features/chat/ui/MarkdownText';

jest.setTimeout(30_000);

const mockCopy = jest.fn(async (_text: string) => undefined);
const mockAnnounce = jest.fn();

jest.mock('expo-clipboard', () => ({
  setStringAsync: (...args: unknown[]) => mockCopy(...args),
}));

jest.mock('@/platform/observability/announcements', () => ({
  announce: (...args: unknown[]) => mockAnnounce(...args),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(require('react-native').View, null, null),
    glyphMap: {},
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f00',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

describe('MarkdownText', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('adds a working copy action to fenced code blocks', async () => {
    const view = await render(<MarkdownText content={'```ts\nconst answer = 42;\n```'} />);

    expect(view.getByText('const answer = 42;')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Copy code'));
    });

    await waitFor(() => expect(mockCopy).toHaveBeenCalledWith('const answer = 42;'));
    expect(mockAnnounce).toHaveBeenCalledWith('Code copied');
  });

  it('keeps headings, ordered lists and quotes readable', async () => {
    const view = await render(
      <MarkdownText content={'# Plan\n\n1. Draft\n2. Review\n\n> Keep it short'} />
    );

    expect(view.getByText('Plan')).toBeTruthy();
    expect(view.getByText('Draft')).toBeTruthy();
    expect(view.getByText('Review')).toBeTruthy();
    expect(view.getByText('Keep it short')).toBeTruthy();
  });

  it('opens safe links through the system handler', async () => {
    const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const view = await render(
      <MarkdownText content={'Read [the docs](https://example.com/docs) now.'} />
    );

    await act(async () => {
      fireEvent.press(view.getByText('the docs'));
    });

    expect(openSpy).toHaveBeenCalledWith('https://example.com/docs');
    openSpy.mockRestore();
  });

  it('renders simple tables with scrollable columns', async () => {
    const view = await render(
      <MarkdownText
        content={'| Step | Status |\n| --- | --- |\n| Draft | Done |\n| Review | Pending |'}
      />
    );

    expect(view.getByText('Step')).toBeTruthy();
    expect(view.getByText('Status')).toBeTruthy();
    expect(view.getByText('Draft')).toBeTruthy();
    expect(view.getByText('Pending')).toBeTruthy();
  });
});
