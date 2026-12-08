/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import type { AgentActionRecord } from '@/engine/agent-actions/types';

import { EmailCard } from './EmailCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#fff',
    surface: '#fff',
    surfaceAlt: '#f5f0ea',
    border: '#e6ded4',
    text: '#241f1b',
    textMuted: '#6f675f',
    textFaint: '#a49a90',
    accent: '#c65f2e',
    accentSoft: '#f8ece5',
    success: '#2f7a4f',
    successSoft: '#e9f4ed',
    warning: '#a86a16',
    warningSoft: '#fbf1dd',
    blue: '#3567a8',
    danger: '#b83243',
    dangerSoft: '#fbeaec',
    inverse: '#241f1b',
    onInverse: '#fff',
  };

  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/shared/hooks/useMotion', () => ({
  useEntrance: () => ({}),
  usePressScale: () => ({
    animatedStyle: {},
    onPressIn: jest.fn(),
    onPressOut: jest.fn(),
  }),
}));

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => undefined) }));

function emailAction(overrides: Partial<AgentActionRecord> = {}): AgentActionRecord {
  return {
    id: 'action_1',
    status: 'draft',
    payload: {
      to: 'maya@example.com',
      subject: 'Friday plan',
      body: 'Here is the plan for Friday.',
    },
    error: null,
    ...overrides,
  } as unknown as AgentActionRecord;
}

describe('EmailCard', () => {
  it('names the real action and recipient and states what will happen', async () => {
    const view = await render(
      <EmailCard
        action={emailAction()}
        busy={null}
        error={null}
        onSend={jest.fn()}
        onOpenDetails={jest.fn()}
      />
    );

    expect(view.getByText('Send to maya@example.com')).toBeTruthy();
    expect(view.getByText('Will be sent to maya@example.com from your account.')).toBeTruthy();
    expect(view.getByText('Orbit is AI and can make mistakes.')).toBeTruthy();
  });

  it('postpones without sending and can be reviewed again', async () => {
    const onSend = jest.fn();
    const view = await render(
      <EmailCard
        action={emailAction()}
        busy={null}
        error={null}
        onSend={onSend}
        onOpenDetails={jest.fn()}
      />
    );

    await act(async () => {
      fireEvent.press(view.getByLabelText('Not now'));
    });

    expect(view.getByText('Postponed. Nothing was sent.')).toBeTruthy();
    expect(view.queryByText('Send to maya@example.com')).toBeNull();
    expect(onSend).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Review email again'));
    });

    expect(view.getByText('Send to maya@example.com')).toBeTruthy();
  });

  it('offers retry after a transient error', async () => {
    const onSend = jest.fn();
    const view = await render(
      <EmailCard
        action={emailAction()}
        busy={null}
        error="Network unavailable"
        onSend={onSend}
        onOpenDetails={jest.fn()}
      />
    );

    expect(view.getByText('Network unavailable')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Retry sending email'));
    });

    expect(onSend).toHaveBeenCalled();
  });

  it('disables the send button while a send is in flight', async () => {
    const view = await render(
      <EmailCard
        action={emailAction()}
        busy="sending"
        error={null}
        onSend={jest.fn()}
        onOpenDetails={jest.fn()}
      />
    );

    expect(view.getByLabelText('Send email to maya@example.com')).toBeDisabled();
  });
});
