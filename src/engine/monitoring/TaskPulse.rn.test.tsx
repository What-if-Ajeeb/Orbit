/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { localDayKey } from '@/engine/monitoring/rules';
import type { PulseSnapshot } from '@/engine/monitoring/pulse-data';
import type {
  BriefItem,
  MonitorSettings,
  MonitorSourceStatus,
  StoredBrief,
} from '@/engine/monitoring/types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);

const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();
const TODAY = localDayKey(NOW);
const YESTERDAY = localDayKey(NOW - 24 * 60 * 60 * 1000);

const mockPush = jest.fn();
const mockLoadPulseSnapshot = jest.fn();
const mockRefreshPulseBrief = jest.fn();

jest.mock('expo-router', () => {
  const ReactModule = require('react');

  return {
    useFocusEffect: (callback: () => void | (() => void)) => {
      ReactModule.useEffect(callback, [callback]);
    },
    useRouter: () => ({ push: mockPush, back: jest.fn() }),
  };
});

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: Object.assign(() => ReactModule.createElement(require('react-native').View, null, null), {
      glyphMap: {},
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
    success: '#2f7a4f',
    warning: '#a86a16',
    danger: '#b83243',
    inverse: '#241f1b',
    onInverse: '#fff',
  };

  return {
    useAppTheme: () => ({ colors, isLight: true, glass: { border: colors.border } }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/shared/ui/Skeleton', () => ({ Skeleton: () => null }));

jest.mock('@/engine/monitoring/pulse-data', () => ({
  loadPulseSnapshot: (...args: unknown[]) => mockLoadPulseSnapshot(...args),
  refreshPulseBrief: (...args: unknown[]) => mockRefreshPulseBrief(...args),
}));

const { TaskPulse } = require('@/features/tasks/ui/TaskPulse') as typeof import('@/features/tasks/ui/TaskPulse');

function settings(overrides: Partial<MonitorSettings> = {}): MonitorSettings {
  return {
    enabled: true,
    intervalHours: 4,
    briefTime: '08:00',
    quietHours: { enabled: false, start: '22:00', end: '07:00' },
    dailyAlertCap: 5,
    thresholds: { approvalHours: 6, questionHours: 24 },
    sources: { tasks: true, agent: true, chats: true, calendar: false, gmail: false },
    aiBrief: false,
    pausedUntil: null,
    ...overrides,
  };
}

const statuses: MonitorSourceStatus[] = [
  { source: 'tasks', state: 'ready', detail: 'Read-only check finished.', checkedAt: NOW - 60_000 },
  { source: 'agent', state: 'ready', detail: 'Read-only check finished.', checkedAt: NOW - 60_000 },
  { source: 'chats', state: 'ready', detail: 'Read-only check finished.', checkedAt: NOW - 60_000 },
];

function item(overrides: Partial<BriefItem> & Pick<BriefItem, 'fingerprint' | 'title' | 'source' | 'group'>): BriefItem {
  return {
    occurredAt: NOW - 60 * 60 * 1000,
    ...overrides,
  };
}

function brief(
  localDate: string,
  items: BriefItem[],
  aiSummary: string | null = null
): StoredBrief {
  return {
    id: localDate === TODAY ? 2 : 1,
    userId: 1,
    localDate,
    generatedAt: NOW - 60 * 60 * 1000,
    trigger: 'manual',
    verifiedText: 'Verified brief',
    aiSummary,
    items,
    sourceStatuses: statuses,
    messageId: null,
  };
}

function snapshot(overrides: Partial<PulseSnapshot> = {}): PulseSnapshot {
  const todayBrief = brief(
    TODAY,
    [
      item({
        group: 'action_required',
        fingerprint: 'agent:1:approval',
        title: 'Agent: Send invoice',
        source: 'agent',
        detail: 'Waiting for approval.',
        deepLink: '/task/1',
      }),
      item({
        group: 'action_required',
        fingerprint: 'agent:2:approval',
        title: 'Agent: Review draft',
        source: 'agent',
      }),
      item({
        group: 'today',
        fingerprint: 'tasks:3:due',
        title: 'Task: Pay rent',
        source: 'tasks',
      }),
      item({
        group: 'gone_quiet',
        fingerprint: 'chats:4:unanswered',
        title: 'Chat: Unanswered question',
        source: 'chats',
      }),
    ],
    'Start with the invoice.'
  );

  const yesterdayBrief = brief(YESTERDAY, [
    item({
      group: 'watching',
      fingerprint: 'tasks:9:watching',
      title: 'Task: Yesterday item',
      source: 'tasks',
    }),
  ]);

  return {
    settings: settings(),
    latestBrief: todayBrief,
    briefs: [todayBrief, yesterdayBrief],
    openItems: [],
    runs: [{ userId: 1, startedAt: NOW - 5 * 60 * 1000, finishedAt: NOW, sourcesJson: '[]', foundCount: 4, error: null }],
    statuses,
    now: NOW,
    ...overrides,
  };
}

async function renderPulse() {
  const view = await render(<TaskPulse db={{} as never} userId={1} bottomInset={0} />);

  await waitFor(() => expect(view.getByText('Morning brief')).toBeTruthy());

  return view;
}

describe('Pulse morning brief', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLoadPulseSnapshot.mockResolvedValue(snapshot());
  });

  it('renders today’s brief as a grouped, source-backed read', async () => {
    const view = await renderPulse();

    expect(view.getByText('2 need action. 1 item today. 1 waiting on you.')).toBeTruthy();
    expect(view.getByText('Send invoice')).toBeTruthy();
    expect(view.getByText('Review draft')).toBeTruthy();
    expect(view.getByText('Pay rent')).toBeTruthy();
    expect(view.getByText('Unanswered question')).toBeTruthy();
    expect(view.getByRole('header', { name: 'Needs action' })).toBeTruthy();
    expect(view.getByRole('header', { name: 'Today' })).toBeTruthy();
    expect(view.getByRole('header', { name: 'Gone quiet' })).toBeTruthy();
    expect(view.getByText('AI note, not verified')).toBeTruthy();
    expect(view.getByText('Start with the invoice.')).toBeTruthy();
    expect(view.getAllByText('Ready')).toHaveLength(3);
  });

  it('shows a past brief only when the user asks for it', async () => {
    const view = await renderPulse();

    fireEvent.press(view.getByRole('button', { name: 'Show brief for Yesterday' }));

    await waitFor(() => expect(view.getByText('Viewing a past brief.')).toBeTruthy());
    expect(view.getByText('Yesterday item')).toBeTruthy();
    expect(view.queryByText('Send invoice')).toBeNull();

    fireEvent.press(view.getByRole('button', { name: "Back to today's brief" }));

    await waitFor(() => expect(view.getByText('Send invoice')).toBeTruthy());
    expect(view.queryByText('Viewing a past brief.')).toBeNull();
  });

  it('does not present yesterday’s brief as today’s', async () => {
    const yesterday = brief(YESTERDAY, [
      item({
        group: 'watching',
        fingerprint: 'tasks:9:watching',
        title: 'Task: Yesterday item',
        source: 'tasks',
      }),
    ]);

    mockLoadPulseSnapshot.mockResolvedValue(
      snapshot({ latestBrief: yesterday, briefs: [yesterday] })
    );

    const view = await renderPulse();

    expect(view.getByText('No brief yet')).toBeTruthy();
    expect(
      view.getByText('No brief yet today. Your latest brief is in history below.')
    ).toBeTruthy();
    expect(view.queryByText('Yesterday item')).toBeNull();

    fireEvent.press(view.getByRole('button', { name: 'Show brief for Yesterday' }));

    await waitFor(() => expect(view.getByText('Yesterday item')).toBeTruthy());
    expect(view.getByText('Viewing a past brief.')).toBeTruthy();
  });

  it('refreshes the brief from Pulse and reports the real finding count', async () => {
    const newToday = brief(TODAY, [
      item({
        group: 'today',
        fingerprint: 'tasks:5:due',
        title: 'Task: New item',
        source: 'tasks',
      }),
    ]);
    const updated = snapshot({ latestBrief: newToday, briefs: [newToday] });

    mockRefreshPulseBrief.mockResolvedValue({
      enabled: true,
      paused: false,
      brief: null,
      stored: null,
      statuses,
      errors: [],
      findings: 2,
    });

    const view = await renderPulse();
    mockLoadPulseSnapshot.mockResolvedValue(updated);

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Refresh brief' }));
    });

    await waitFor(() => expect(mockRefreshPulseBrief).toHaveBeenCalledWith({}, 1));
    await waitFor(() => expect(view.getByText('New item')).toBeTruthy());
    expect(view.getByText('Brief refreshed from 2 open items.')).toBeTruthy();
  });

  it('keeps the off state honest and links to monitoring settings', async () => {
    mockLoadPulseSnapshot.mockResolvedValue(
      snapshot({ settings: settings({ enabled: false }), latestBrief: null, briefs: [] })
    );

    const view = await renderPulse();

    expect(view.getByText('Pulse is off. Nothing is scanned, scheduled or sent.')).toBeTruthy();
    expect(view.queryByText('Refresh brief')).toBeNull();

    fireEvent.press(view.getByRole('button', { name: 'Open monitoring settings' }));

    expect(mockPush).toHaveBeenCalledWith('/settings/monitoring');
  });
});
