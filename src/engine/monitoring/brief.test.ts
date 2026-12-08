import { describe, expect, it } from 'vitest';

import { buildBrief, formatAlertMessage, formatBriefMessage } from '@/engine/monitoring/brief';
import { DEFAULT_MONITOR_SETTINGS, type MonitorFinding } from '@/engine/monitoring/types';

const NOW = new Date(2026, 0, 2, 8, 0, 0).getTime();
const H = 60 * 60 * 1000;

const due: MonitorFinding = {
  fingerprint: 'tasks:1:due',
  source: 'tasks',
  kind: 'due',
  itemId: '1',
  title: 'Pay rent',
  occurredAt: NOW + 2 * H,
  deepLink: '/task/1',
};
const waiting: MonitorFinding = {
  fingerprint: 'agent:a1:approval',
  source: 'agent',
  kind: 'approval',
  itemId: 'a1',
  title: 'Task a1 needs approval',
  occurredAt: NOW - 8 * H,
};
const question: MonitorFinding = {
  fingerprint: 'chats:m2:unanswered',
  source: 'chats',
  kind: 'unanswered',
  itemId: 'm2',
  title: 'Research chat',
  occurredAt: NOW - 30 * H,
};
const snoozed: MonitorFinding = {
  fingerprint: 'tasks:9:overdue',
  source: 'tasks',
  kind: 'overdue',
  itemId: '9',
  title: 'Hidden until later',
  occurredAt: NOW - 2 * H,
};

describe('daily brief builder', () => {
  it('groups findings deterministically without copying message bodies', () => {
    const brief = buildBrief({
      findings: [question, due, waiting],
      settings: DEFAULT_MONITOR_SETTINGS,
      now: NOW,
    });

    expect(brief.localDate).toBe('2026-01-02');
    expect(brief.actionRequired.map((item) => item.fingerprint)).toEqual([
      'agent:a1:approval',
      'tasks:1:due',
    ]);
    expect(brief.goneQuiet.map((item) => item.fingerprint)).toEqual([
      'chats:m2:unanswered',
    ]);
    expect(formatBriefMessage(brief)).toContain('- Task: Pay rent');
    expect(formatBriefMessage(brief)).not.toContain('research chat body');
  });

  it('filters resolved, snoozed and duplicate findings', () => {
    const brief = buildBrief({
      findings: [due, due, snoozed, waiting],
      states: {
        'tasks:9:overdue': {
          firstSeenAt: NOW - 3 * H,
          lastAlertedAt: null,
          snoozedUntil: NOW + H,
          resolvedAt: null,
        },
        'agent:a1:approval': {
          firstSeenAt: NOW - 9 * H,
          lastAlertedAt: null,
          snoozedUntil: null,
          resolvedAt: NOW - H,
        },
      },
      settings: DEFAULT_MONITOR_SETTINGS,
      now: NOW,
    });

    expect(brief.items.map((item) => item.fingerprint)).toEqual(['tasks:1:due']);
  });

  it('formats alert labels by reason', () => {
    expect(formatAlertMessage(due, 'action_required')).toBe('Needs action: Task: Pay rent');
    expect(formatAlertMessage(question, 'gone_quiet')).toBe('Gone quiet: Chat: Research chat');
  });
});
