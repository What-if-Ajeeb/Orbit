/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';

import type { AgentActionRecord } from '@/engine/agent-actions/types';

import { MeetingCard } from './MeetingCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);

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
    success: '#0f0',
    successSoft: '#040',
  };

  return {
    useAppTheme: () => ({ colors, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => undefined) }));

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

function meetingAction(overrides: Partial<AgentActionRecord> = {}): AgentActionRecord {
  return {
    id: 'action_meeting',
    status: 'draft',
    payload: {
      title: 'Harbor sync',
      start: '2026-12-05T17:00:00.000Z',
      end: '2026-12-05T18:00:00.000Z',
      location: 'Google Meet',
      notes: 'Project sync',
    },
    result: null,
    error: null,
    ...overrides,
  } as unknown as AgentActionRecord;
}

describe('MeetingCard', () => {
  it('renders the shared layout, effect line and header copy without Not now', async () => {
    const view = await render(
      <MeetingCard
        action={meetingAction()}
        busy={null}
        error={null}
        onAddToCalendar={jest.fn()}
        onEdit={jest.fn()}
        onOpenDetails={jest.fn()}
      />
    );

    expect(view.getByLabelText('Copy meeting details')).toBeTruthy();
    expect(view.getByText(/Adds to your calendar:/)).toBeTruthy();
    expect(view.queryByText('Not now')).toBeNull();
    expect(view.getByLabelText('Edit meeting details')).toBeTruthy();
    expect(view.getByLabelText('Add meeting to calendar')).toBeTruthy();
  });

  it('omits empty optional rows and stretches the footer actions', async () => {
    const view = await render(
      <MeetingCard
        action={meetingAction({
          payload: {
            title: 'Meeting',
            start: '2026-12-05T17:00:00.000Z',
            end: '2026-12-05T18:00:00.000Z',
          },
        })}
        busy={null}
        error={null}
        onAddToCalendar={jest.fn()}
        onEdit={jest.fn()}
        onOpenDetails={jest.fn()}
      />
    );

    expect(view.queryByText('Title')).toBeNull();
    expect(view.queryByText('Location')).toBeNull();
    expect(view.queryByText('Notes')).toBeNull();

    const actions = StyleSheet.flatten(view.getByTestId('meeting-card-actions').props.style);
    expect(actions.flex).toBe(1);
  });

  it('offers Retry only while the meeting is known not to have been added', async () => {
    const onAddToCalendar = jest.fn();
    const view = await render(
      <MeetingCard
        action={meetingAction()}
        busy={null}
        error="Network unavailable"
        onAddToCalendar={onAddToCalendar}
        onEdit={jest.fn()}
        onOpenDetails={jest.fn()}
      />
    );

    fireEvent.press(view.getByLabelText('Retry adding meeting'));

    expect(onAddToCalendar).toHaveBeenCalledTimes(1);
  });

  it('shows the calm message without Retry when the outcome is unknown', async () => {
    const view = await render(
      <MeetingCard
        action={meetingAction({ status: 'failed' })}
        busy={null}
        error="Network unavailable"
        onAddToCalendar={jest.fn()}
        onEdit={jest.fn()}
        onOpenDetails={jest.fn()}
      />
    );

    expect(
      view.getByText('Could not confirm. Check your calendar before trying again.')
    ).toBeTruthy();
    expect(view.queryByLabelText('Retry adding meeting')).toBeNull();
  });
});
