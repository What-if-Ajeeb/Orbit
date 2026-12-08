/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

const mockDismiss = jest.fn();
let mockReaction: any = null;
let mockMode: 'off' | 'minimal' | 'full' = 'full';

jest.mock('@/features/buddy/ui/BuddyAvatar', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  return {
    BuddyAvatar: (props: { speciesId: string; formId?: string }) =>
      ReactModule.createElement(View, {
        testID: 'docked-buddy-sprite',
        accessibilityLabel: `sprite:${props.speciesId}:${props.formId ?? ''}`,
      }),
  };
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
    accentStrong: '#c65f2e',
    success: '#2f7a4f',
    warning: '#9A6200',
    warningSoft: 'rgba(154, 98, 0, 0.12)',
    onInverse: '#fff',
  };
  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/features/buddy/state/reactions-context', () => ({
  useBuddyReactions: () => ({
    reaction: mockReaction,
    recent: [],
    mode: mockMode,
    dismiss: mockDismiss,
  }),
}));

const { DockedBuddyCompanion } = require('@/features/buddy/ui/DockedBuddyCompanion') as typeof import('@/features/buddy/ui/DockedBuddyCompanion');

describe('DockedBuddyCompanion', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockDismiss.mockClear();
    mockMode = 'full';
    mockReaction = {
      eventKey: 'task:1:task-1:9:completed',
      eventType: 'task_completed',
      templateId: 'task_completed:0',
      action: 'Kiko perks up — celebrates the finish.',
      comment: 'One task is done and verified.',
      message: 'Kiko perks up — celebrates the finish. One task is done and verified.',
      tone: 'default',
      speciesId: 'fox',
      formId: 'fox_base',
      displayName: 'Kiko',
      animation: 'celebrating',
      mood: 'happy',
      presentation: 'inline',
      animate: true,
      durationMs: 1800,
      dockDurationMs: 8000,
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the docked sprite and local reaction copy beside the composer', async () => {
    const view = await render(<DockedBuddyCompanion />);
    await act(async () => {});

    expect(view.getByTestId('docked-buddy-companion')).toBeTruthy();
    expect(view.getByTestId('docked-buddy-sprite')).toBeTruthy();
    expect(view.getByText('Kiko perks up — celebrates the finish.')).toBeTruthy();
    expect(view.getByText('One task is done and verified.')).toBeTruthy();
    expect(view.getByTestId('docked-buddy-companion').props.accessibilityHint).toContain('Nothing is approved');
  });

  it('auto-hides after eight seconds without touching agent state', async () => {
    const view = await render(<DockedBuddyCompanion />);
    await act(async () => {});

    await act(async () => {
      jest.advanceTimersByTime(8_000);
    });

    expect(mockDismiss).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId('docked-buddy-companion')).toBeNull();
  });

  it('dismisses on tap without approving or controlling anything', async () => {
    const view = await render(<DockedBuddyCompanion />);
    await act(async () => {});

    await act(async () => {
      fireEvent.press(view.getByTestId('docked-buddy-companion'));
    });

    expect(mockDismiss).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId('docked-buddy-companion')).toBeNull();
  });

  it('hides the sprite when reactions are off', async () => {
    mockMode = 'off';
    const view = await render(<DockedBuddyCompanion />);
    await act(async () => {});

    expect(view.queryByTestId('docked-buddy-companion')).toBeNull();
    expect(view.queryByTestId('docked-buddy-sprite')).toBeNull();
  });

  it('keeps suppressed and background-only reactions off the dock', async () => {
    mockReaction.presentation = 'suppressed';
    const suppressed = await render(<DockedBuddyCompanion />);
    await act(async () => {});
    expect(suppressed.queryByTestId('docked-buddy-companion')).toBeNull();
    await act(async () => { suppressed.unmount(); });

    mockReaction.presentation = 'history_only';
    const background = await render(<DockedBuddyCompanion />);
    await act(async () => {});
    expect(background.queryByTestId('docked-buddy-companion')).toBeNull();
  });
});
