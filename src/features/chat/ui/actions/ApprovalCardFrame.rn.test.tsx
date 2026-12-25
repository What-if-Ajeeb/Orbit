/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Pressable } from 'react-native';

import { AppText } from '@/shared/ui/AppText';

import { ApprovalCardFrame, ApprovalError } from './ApprovalCardFrame';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    accentSoft: '#420',
    danger: '#f00',
    dangerSoft: '#400',
  };

  return {
    useAppTheme: () => ({ colors, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

describe('ApprovalCardFrame', () => {
  it('renders the shared header, rows, body, attachment, effect and footer', async () => {
    const view = await render(
      <ApprovalCardFrame
        accessibilityLabel="Test approval"
        typeLabel="Email"
        typeIcon="mail-outline"
        title="Friday plan"
        headerActions={
          <Pressable accessibilityLabel="Copy card">
            <AppText>Copy</AppText>
          </Pressable>
        }
        rows={[{ label: 'To', value: 'maya@example.com' }]}
        body={'Long body line.\n'.repeat(12)}
        attachment={{ name: 'plan.pdf', size: 2048 }}
        effectLine="Sends from your account to maya@example.com"
        footer={
          <Pressable accessibilityLabel="Send card">
            <AppText>Send</AppText>
          </Pressable>
        }
      >
        <AppText>Card state</AppText>
      </ApprovalCardFrame>
    );

    expect(view.getByText('Email')).toBeTruthy();
    expect(view.getByText('Friday plan')).toBeTruthy();
    expect(view.getByLabelText('Copy card')).toBeTruthy();
    expect(view.getByText('To')).toBeTruthy();
    expect(view.getByText('maya@example.com')).toBeTruthy();
    expect(view.getByText('plan.pdf')).toBeTruthy();
    expect(view.getByText('2 KB')).toBeTruthy();
    expect(view.getByText('Sends from your account to maya@example.com')).toBeTruthy();
    expect(view.getByText('Card state')).toBeTruthy();
    expect(view.getByLabelText('Send card')).toBeTruthy();
    expect(view.getByText('Orbit is AI and can make mistakes.')).toBeTruthy();

    fireEvent.press(view.getByLabelText('Show more message'));
    await waitFor(() => expect(view.getByText('Show less')).toBeTruthy());
  });

  it('does not repeat the type label when it matches the title', async () => {
    const view = await render(
      <ApprovalCardFrame
        accessibilityLabel="Meeting card"
        typeLabel="Meeting"
        typeIcon="calendar-outline"
        title="Meeting"
      />
    );

    expect(view.getAllByText('Meeting')).toHaveLength(1);
  });

  it('renders no attachment chip without attachment data', async () => {
    const view = await render(
      <ApprovalCardFrame
        accessibilityLabel="No attachment"
        typeLabel="Meeting"
        typeIcon="calendar-outline"
        title="Sync"
      />
    );

    expect(view.queryByTestId('approval-attachment')).toBeNull();
  });
});

describe('ApprovalError', () => {
  it('offers Retry when the action is known not to have run', async () => {
    const onRetry = jest.fn();
    const view = await render(
      <ApprovalError message="Network unavailable" canRetry onRetry={onRetry} />
    );

    fireEvent.press(view.getByLabelText('Retry'));

    expect(view.getByText('Network unavailable')).toBeTruthy();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the calm message without Retry when the outcome is unknown', async () => {
    const view = await render(
      <ApprovalError message="Network unavailable" canRetry={false} checkWhere="your sent mail" />
    );

    expect(
      view.getByText('Could not confirm. Check your sent mail before trying again.')
    ).toBeTruthy();
    expect(view.queryByLabelText('Retry')).toBeNull();
  });
});
