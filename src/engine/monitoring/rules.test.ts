import { describe, expect, it } from 'vitest';

import {
  attentionReason,
  evaluateAlert,
  findingFingerprint,
  isGoneQuiet,
  isWithinQuietHours,
  localDayKey,
  selectAlerts,
  type AlertContext,
} from '@/engine/monitoring/rules';
import { DEFAULT_MONITOR_SETTINGS, type MonitorFinding } from '@/engine/monitoring/types';

const H = 60 * 60 * 1000;
const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();

function finding(overrides: Partial<MonitorFinding> = {}): MonitorFinding {
  return {
    fingerprint: 'tasks:1:due',
    source: 'tasks',
    kind: 'due',
    itemId: '1',
    title: 'Pay electricity bill',
    occurredAt: NOW + 2 * H,
    ...overrides,
  };
}

function context(overrides: Partial<AlertContext> = {}): AlertContext {
  return {
    now: NOW,
    settings: { ...DEFAULT_MONITOR_SETTINGS, enabled: true, pausedUntil: null },
    alertsToday: 0,
    ...overrides,
  };
}

describe('monitoring rules', () => {
  it('builds stable fingerprints from source, item id, and kind', () => {
    expect(findingFingerprint('chats', '42', 'unanswered')).toBe('chats:42:unanswered');
    expect(findingFingerprint('chats', '42', 'unanswered')).toBe(
      findingFingerprint('chats', '42', 'unanswered')
    );
    expect(findingFingerprint('chats', '42', 'unanswered')).not.toBe(
      findingFingerprint('chats', '42', 'approval')
    );
  });

  it('classifies action-required findings without inventing plain chat turns', () => {
    expect(attentionReason(finding(), context().settings, NOW)).toBe('action_required');
    expect(
      attentionReason(finding({ kind: 'due', occurredAt: NOW + 25 * H }), context().settings, NOW)
    ).toBeNull();
    expect(
      attentionReason(finding({ kind: 'due', occurredAt: NOW - H }), context().settings, NOW)
    ).toBeNull();
    expect(
      attentionReason(finding({ kind: 'overdue' }), context().settings, NOW)
    ).toBe('action_required');
    expect(
      attentionReason(finding({ source: 'agent', kind: 'approval' }), context().settings, NOW)
    ).toBe('action_required');
    expect(
      attentionReason(finding({ source: 'agent', kind: 'failed' }), context().settings, NOW)
    ).toBeNull();
    expect(
      attentionReason(
        finding({ source: 'agent', kind: 'failed', hasTools: true }),
        context().settings,
        NOW
      )
    ).toBe('action_required');
  });

  it('applies gone-quiet thresholds with fixed clocks', () => {
    const waiting = finding({
      source: 'agent',
      kind: 'approval',
      occurredAt: NOW - 5 * H,
    });
    expect(isGoneQuiet(waiting, context().settings, NOW)).toBe(false);
    expect(isGoneQuiet({ ...waiting, occurredAt: NOW - 6 * H }, context().settings, NOW)).toBe(true);

    const question = finding({
      source: 'chats',
      kind: 'unanswered',
      occurredAt: NOW - 23 * H,
    });
    expect(attentionReason(question, context().settings, NOW)).toBeNull();
    expect(
      attentionReason(
        { ...question, occurredAt: NOW - 24 * H },
        context().settings,
        NOW
      )
    ).toBe('gone_quiet');

    const custom = { ...DEFAULT_MONITOR_SETTINGS, thresholds: { approvalHours: 1, questionHours: 2 } };
    expect(isGoneQuiet(waiting, custom, NOW)).toBe(true);
  });

  it('honors quiet hours that cross midnight and local day keys', () => {
    const quiet = DEFAULT_MONITOR_SETTINGS.quietHours;
    expect(isWithinQuietHours(new Date(2026, 0, 2, 23, 30).getTime(), quiet)).toBe(true);
    expect(isWithinQuietHours(new Date(2026, 0, 2, 3, 0).getTime(), quiet)).toBe(true);
    expect(isWithinQuietHours(NOW, quiet)).toBe(false);
    expect(isWithinQuietHours(NOW, { ...quiet, enabled: false })).toBe(false);
    expect(localDayKey(new Date(2026, 0, 2, 23, 30).getTime())).toBe('2026-01-02');
  });

  it('alerts once, re-alerts after 24 h, and respects snooze and pause', () => {
    const item = finding();
    expect(evaluateAlert(item, undefined, context()).alert).toBe(true);

    expect(
      evaluateAlert(item, { firstSeenAt: NOW - H, lastAlertedAt: NOW - H, snoozedUntil: null, resolvedAt: null }, context())
    ).toMatchObject({ reason: 'recently-alerted', alert: false });
    expect(
      evaluateAlert(
        item,
        { firstSeenAt: NOW - 25 * H, lastAlertedAt: NOW - 25 * H, snoozedUntil: null, resolvedAt: null },
        context()
      ).alert
    ).toBe(true);

    expect(
      evaluateAlert(
        item,
        { firstSeenAt: NOW - 2 * H, lastAlertedAt: null, snoozedUntil: NOW + 2 * H, resolvedAt: null },
        context()
      )
    ).toMatchObject({ reason: 'snoozed', alert: false });
    expect(
      evaluateAlert(item, undefined, context({ settings: { ...context().settings, pausedUntil: NOW + H } }))
    ).toMatchObject({ reason: 'paused', alert: false });
    expect(
      evaluateAlert(
        item,
        { firstSeenAt: NOW - H, lastAlertedAt: null, snoozedUntil: null, resolvedAt: NOW - H },
        context()
      )
    ).toMatchObject({ reason: 'resolved', alert: false });
  });

  it('enforces the daily cap, quiet hours, and muted channels', () => {
    const item = finding();
    expect(evaluateAlert(item, undefined, context({ alertsToday: 5 }))).toMatchObject({
      reason: 'daily-cap',
      alert: false,
    });
    const evening = new Date(2026, 0, 2, 22, 30).getTime();
    expect(
      evaluateAlert(
        { ...item, occurredAt: evening + H },
        undefined,
        context({ now: evening })
      )
    ).toMatchObject({ reason: 'quiet-hours', alert: false });
    expect(
      evaluateAlert(
        finding({ channelId: 'channel-1' }),
        undefined,
        context({ mutedChannelIds: new Set(['channel-1']) })
      )
    ).toMatchObject({ reason: 'muted', alert: false });
  });

  it('selects action-required findings first under the cap', () => {
    const stale = finding({
      fingerprint: 'chats:9:unanswered',
      source: 'chats',
      kind: 'unanswered',
      itemId: '9',
      occurredAt: NOW - 30 * H,
    });
    const approval = finding({
      fingerprint: 'agent:3:approval',
      source: 'agent',
      kind: 'approval',
      itemId: '3',
      occurredAt: NOW - 2 * H,
    });
    const due = finding();

    const decisions = selectAlerts({
      findings: [stale, due, approval],
      states: {},
      context: context({ settings: { ...context().settings, dailyAlertCap: 2 } }),
    });

    expect(decisions.map((decision) => [decision.finding.fingerprint, decision.alert])).toEqual([
      ['chats:9:unanswered', false],
      ['tasks:1:due', true],
      ['agent:3:approval', true],
    ]);
    expect(decisions[0].reason).toBe('daily-cap');
  });
});
