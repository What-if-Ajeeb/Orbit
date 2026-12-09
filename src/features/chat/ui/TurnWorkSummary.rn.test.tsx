/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import type { ToolExecutionEvent } from '@/engine/chat/chat-store';

import { summarizeWork, TurnWorkSummary } from './TurnWorkSummary';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#fff',
    border: '#e6ded4',
    text: '#241f1b',
    textMuted: '#6f675f',
    textFaint: '#a49a90',
    accent: '#c65f2e',
    success: '#2f7a4f',
    danger: '#b83243',
  };

  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('./ToolStatusList', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');

  return { ToolStatusList: () => ReactModule.createElement(Text, null, 'TOOL_DETAILS') };
});

function event(overrides: Partial<ToolExecutionEvent> = {}): ToolExecutionEvent {
  return {
    id: 'e1',
    toolName: 'create_task',
    status: 'success',
    startedAt: 1_000,
    endedAt: 5_000,
    summary: 'Created task',
    ...overrides,
  };
}

describe('summarizeWork', () => {
  it('summarizes duration and steps when timestamps exist', () => {
    expect(summarizeWork([event(), event({ id: 'e2', startedAt: 2_000, endedAt: 7_000 })])).toBe(
      'Worked for 6s, 2 steps'
    );
  });

  it('uses durationMs when endedAt is missing', () => {
    expect(summarizeWork([event({ endedAt: undefined, durationMs: 3_000 })])).toBe(
      'Worked for 3s, 1 step'
    );
  });

  it('falls back to steps only when timestamps are missing', () => {
    expect(
      summarizeWork([
        event({ startedAt: undefined as unknown as number }),
        event({ id: 'e2' }),
      ])
    ).toBe('2 steps');
  });
});

describe('TurnWorkSummary', () => {
  it('is muted by default and reveals the tool list on tap', async () => {
    const view = await render(<TurnWorkSummary events={[event()]} />);

    expect(view.getByText('Worked for 4s, 1 step')).toBeTruthy();
    expect(view.queryByText('TOOL_DETAILS')).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByTestId('turn-work-summary'));
    });

    expect(view.getByText('TOOL_DETAILS')).toBeTruthy();
  });

  it('renders nothing without tool events', async () => {
    const view = await render(<TurnWorkSummary events={[]} />);

    expect(view.queryByTestId('turn-work-summary')).toBeNull();
  });
});
