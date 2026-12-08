/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { AddChannelButton } from './AddChannelButton';

const mockCreateChannelForPlugin = jest.fn(async (..._args: unknown[]) => undefined);
let mockChannels: { id: string; pluginId: string | null; name: string }[] = [];

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(require('react-native').View, null, null),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surfaceAlt: '#222',
    border: '#333',
    textMuted: '#aaa',
    accent: '#f80',
    accentSoft: '#421',
    white: '#fff',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/features/channels/state/context', () => ({
  useChannels: () => ({
    channels: mockChannels,
    createChannelForPlugin: (...args: unknown[]) =>
      mockCreateChannelForPlugin(...args),
  }),
}));

describe('AddChannelButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChannels = [];
  });

  it('adds an installed plugin as a channel', async () => {
    const view = await render(<AddChannelButton pluginId="calendar" label="Calendar" />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Add Calendar as a channel'));
    });

    await waitFor(() => {
      expect(mockCreateChannelForPlugin).toHaveBeenCalledWith('calendar', 'Calendar');
    });
  });

  it('shows an added state when the plugin already has a channel', async () => {
    mockChannels = [{ id: 'ch_1', pluginId: 'calendar', name: 'Calendar' }];
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);

    const view = await render(<AddChannelButton pluginId="calendar" label="Calendar" />);

    expect(
      view.getByLabelText('Calendar is already a channel').props.accessibilityState.selected
    ).toBe(true);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Calendar is already a channel'));
    });

    expect(alertSpy).toHaveBeenCalledWith(
      'Channel already exists',
      expect.stringContaining('#Calendar')
    );
    expect(mockCreateChannelForPlugin).not.toHaveBeenCalled();
  });
});
