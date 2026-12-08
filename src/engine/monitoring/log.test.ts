import { describe, expect, it } from 'vitest';

import { formatRelativeTime, toMonitorLogEntry, toMonitorRunRow } from '@/engine/monitoring/log';
import type { MonitorFinding } from '@/engine/monitoring/types';

const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();

const finding: MonitorFinding = {
  fingerprint: 'tasks:1:overdue',
  source: 'tasks',
  kind: 'overdue',
  itemId: '1',
  title: 'Pay rent',
  occurredAt: NOW - 3 * 60 * 60 * 1000,
};

describe('monitoring log formatting', () => {
  it('renders relative times and safe run source lists', () => {
    expect(formatRelativeTime(NOW - 30 * 60_000, NOW)).toBe('30 min ago');
    expect(formatRelativeTime(NOW - 26 * 60 * 60_000, NOW)).toBe('yesterday');
    expect(formatRelativeTime(NOW + 30 * 60_000, NOW)).toBe('in 30 min');
    expect(formatRelativeTime(NOW + 2 * 60 * 60_000, NOW)).toBe('in 2 h');
    expect(formatRelativeTime(NOW + 26 * 60 * 60_000, NOW)).toBe('tomorrow');

    const row = toMonitorRunRow({
      startedAt: NOW,
      sourcesJson: '["tasks","agent",42]',
      foundCount: 3,
      error: null,
    });
    expect(row.sources).toEqual(['tasks', 'agent']);
  });

  it('summarizes item state without message bodies', () => {
    expect(
      toMonitorLogEntry({
        finding,
        state: {
          firstSeenAt: NOW - 5 * 60 * 60_000,
          lastAlertedAt: NOW - 2 * 60 * 60_000,
          snoozedUntil: null,
          resolvedAt: null,
        },
        now: NOW,
      })
    ).toMatchObject({ title: 'Pay rent', state: 'alerted', detail: 'Alerted 2 h ago' });

    expect(
      toMonitorLogEntry({
        finding,
        state: {
          firstSeenAt: NOW - 5 * 60 * 60_000,
          lastAlertedAt: null,
          snoozedUntil: new Date(2026, 0, 2, 18, 0, 0).getTime(),
          resolvedAt: null,
        },
        now: NOW,
      })
    ).toMatchObject({ state: 'snoozed', detail: 'Snoozed until 18:00' });
  });
});
