/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { ChatDock } from './ChatDock';

jest.mock('@/shared/theme/context', () => {
  const colors = {
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    warning: '#fa0',
    warningSoft: '#440',
    surfaceAlt: '#222',
    border: '#333',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/features/chat/ui/FollowUpSuggestions', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');
  return {
    FollowUpSuggestions: ({ suggestions }: { suggestions: string[] }) =>
      ReactModule.createElement(Text, null, suggestions.join(' | ')),
  };
});

describe('ChatDock', () => {
  const base = {
    needsInputCount: 0,
    onReview: jest.fn(),
    suggestions: [],
    onSuggestion: jest.fn(),
    voiceHintVisible: false,
    onDismissVoiceHint: jest.fn(),
    hidden: false,
  };

  it('renders nothing when hidden', async () => {
    const view = await render(<ChatDock {...base} hidden />);
    expect(view.toJSON()).toBeNull();
  });

  it('shows the approval banner first and reviews on press', async () => {
    const onReview = jest.fn();
    const view = await render(
      <ChatDock {...base} needsInputCount={2} onReview={onReview} suggestions={['x']} />
    );

    expect(view.getByText('2 need your approval')).toBeTruthy();
    fireEvent.press(view.getByLabelText('2 need your approval. Review.'));
    expect(onReview).toHaveBeenCalledTimes(1);
  });

  it('falls back to the latest suggestion rail and the voice hint', async () => {
    const view = await render(<ChatDock {...base} suggestions={['one', 'two']} />);
    expect(view.getByText('one | two')).toBeTruthy();

    const hint = await render(<ChatDock {...base} voiceHintVisible />);
    fireEvent.press(hint.getByLabelText('Dismiss voice hint'));
    expect(base.onDismissVoiceHint).toHaveBeenCalledTimes(1);
  });
});
