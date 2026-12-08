/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import { FollowUpSuggestions } from '@/features/chat/ui/FollowUpSuggestions';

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
    surface: '#111',
    border: '#333',
    textMuted: '#aaa',
    accent: '#f00',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

describe('FollowUpSuggestions', () => {
  it('renders nothing when there are no suggestions', async () => {
    const view = await render(
      <FollowUpSuggestions suggestions={[]} onSuggestion={jest.fn()} />
    );

    expect(view.toJSON()).toBeNull();
  });

  it('submits the tapped prompt through the supplied handler', async () => {
    const onSuggestion = jest.fn();
    const view = await render(
      <FollowUpSuggestions
        suggestions={['Explain this code line by line', 'Show a simpler version']}
        onSuggestion={onSuggestion}
      />
    );

    expect(view.getByTestId('follow-up-suggestions')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Suggested follow-up: Show a simpler version'));
    });

    expect(onSuggestion).toHaveBeenCalledWith('Show a simpler version');
  });
});
