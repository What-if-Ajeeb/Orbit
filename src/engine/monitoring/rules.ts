import type {
  MonitorFinding,
  MonitorItemState,
  MonitorSettings,
  QuietHours,
} from '@/engine/monitoring/types';

const HOUR_MS = 60 * 60 * 1000;
const RE_ALERT_MS = 24 * HOUR_MS;
const ACTION_WINDOW_MS = 24 * HOUR_MS;

const KIND_PRIORITY: Record<MonitorFinding['kind'], number> = {
  overdue: 100,
  approval: 95,
  blocked: 90,
  needs_input: 85,
  failed: 70,
  due: 65,
  event: 55,
  unread: 45,
  unanswered: 40,
};

/** Stable identity for dedupe across scans and restarts. */
export function findingFingerprint(
  source: MonitorFinding['source'],
  itemId: string,
  kind: MonitorFinding['kind']
): string {
  return `${source}:${itemId}:${kind}`;
}

/**
 * Deterministic ranking. Calendar items gain weight as their start time
 * approaches so an event in the next hour outranks a distant one.
 */
export function findingPriority(finding: MonitorFinding, now = Date.now()): number {
  if (typeof finding.priority === 'number' && Number.isFinite(finding.priority)) {
    return finding.priority;
  }

  const base = KIND_PRIORITY[finding.kind] ?? 0;
  if (finding.kind !== 'event') return base;

  const minutes = Math.round((finding.occurredAt - now) / 60_000);
  if (minutes >= 0 && minutes <= 60) return 92;
  if (minutes > 60 && minutes <= 6 * 60) return 80;
  return base;
}

function minutesFromClock(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return -1;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return -1;

  return hours * 60 + minutes;
}

export function localDayKey(now: number): string {
  const date = new Date(now);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Handles windows that cross midnight, e.g. 22:00-07:00. */
export function isWithinQuietHours(now: number, quietHours: QuietHours): boolean {
  if (!quietHours.enabled) return false;

  const start = minutesFromClock(quietHours.start);
  const end = minutesFromClock(quietHours.end);
  if (start < 0 || end < 0 || start === end) return false;

  const date = new Date(now);
  const current = date.getHours() * 60 + date.getMinutes();

  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

export type AttentionReason = 'action_required' | 'gone_quiet' | null;

/** Pure classification: which findings deserve an alert at this instant. */
export function attentionReason(
  finding: MonitorFinding,
  settings: Pick<MonitorSettings, 'thresholds'>,
  now: number
): AttentionReason {
  switch (finding.kind) {
    case 'overdue':
    case 'approval':
    case 'needs_input':
    case 'blocked':
      return 'action_required';
    case 'due': {
      const remaining = finding.occurredAt - now;
      return remaining >= 0 && remaining <= ACTION_WINDOW_MS ? 'action_required' : null;
    }
    case 'failed':
      return finding.hasTools ? 'action_required' : null;
    case 'event': {
      const remaining = finding.occurredAt - now;
      return remaining >= 0 && remaining <= 2 * HOUR_MS ? 'action_required' : null;
    }
    case 'unread':
      // Unread mail belongs in the brief, not in a push-alert loop.
      return null;
    case 'unanswered': {
      const approvalHours = Math.max(0, settings.thresholds.approvalHours);
      const questionHours = Math.max(0, settings.thresholds.questionHours);
      const isWaiting = finding.source === 'agent';
      const threshold = (isWaiting ? approvalHours : questionHours) * HOUR_MS;
      return now - finding.occurredAt >= threshold ? 'gone_quiet' : null;
    }
    default:
      return null;
  }
}

/**
 * Gone-quiet uses a longer threshold than "needs action": a waiting task is
 * still in the brief before its approval threshold, but not an alert.
 */
export function isGoneQuiet(
  finding: MonitorFinding,
  settings: Pick<MonitorSettings, 'thresholds'>,
  now: number
): boolean {
  if (
    finding.kind === 'approval' ||
    finding.kind === 'needs_input' ||
    finding.kind === 'blocked'
  ) {
    const hours = Math.max(0, settings.thresholds.approvalHours);
    return now - finding.occurredAt >= hours * HOUR_MS;
  }

  return attentionReason(finding, settings, now) === 'gone_quiet';
}

export type AlertDecisionReason =
  | 'allowed'
  | 'resolved'
  | 'not-actionable'
  | 'muted'
  | 'paused'
  | 'snoozed'
  | 'quiet-hours'
  | 'daily-cap'
  | 'recently-alerted';

export type AlertContext = {
  now: number;
  settings: MonitorSettings;
  /** Alerts already sent in the current local day, including this run's picks. */
  alertsToday: number;
  mutedChannelIds?: ReadonlySet<string>;
};

export type AlertDecision = {
  finding: MonitorFinding;
  reason: AlertDecisionReason;
  alert: boolean;
};

export function evaluateAlert(
  finding: MonitorFinding,
  state: MonitorItemState | undefined,
  context: AlertContext
): AlertDecision {
  const deny = (reason: AlertDecisionReason): AlertDecision => ({
    finding,
    reason,
    alert: false,
  });

  if (state?.resolvedAt != null) return deny('resolved');
  if (!attentionReason(finding, context.settings, context.now)) return deny('not-actionable');
  if (finding.channelId && context.mutedChannelIds?.has(finding.channelId)) {
    return deny('muted');
  }
  if (context.settings.pausedUntil != null && context.now < context.settings.pausedUntil) {
    return deny('paused');
  }
  if (state?.snoozedUntil != null && context.now < state.snoozedUntil) {
    return deny('snoozed');
  }
  if (isWithinQuietHours(context.now, context.settings.quietHours)) {
    return deny('quiet-hours');
  }
  if (context.alertsToday >= Math.max(0, context.settings.dailyAlertCap)) {
    return deny('daily-cap');
  }
  if (
    state?.lastAlertedAt != null &&
    context.now - state.lastAlertedAt < RE_ALERT_MS
  ) {
    return deny('recently-alerted');
  }

  return { finding, reason: 'allowed', alert: true };
}

/**
 * Deterministic pick order so the daily cap always favors action-required
 * items, then the oldest unresolved ones, then fingerprints.
 */
export function selectAlerts(input: {
  findings: readonly MonitorFinding[];
  states: Readonly<Record<string, MonitorItemState>>;
  context: AlertContext;
}): AlertDecision[] {
  const candidates = input.findings
    .filter(
      (finding) =>
        attentionReason(finding, input.context.settings, input.context.now) !== null
    )
    .slice()
    .sort((a, b) => {
      const aAction =
        attentionReason(a, input.context.settings, input.context.now) === 'action_required';
      const bAction =
        attentionReason(b, input.context.settings, input.context.now) === 'action_required';
      if (aAction !== bAction) return aAction ? -1 : 1;
      if (a.occurredAt !== b.occurredAt) return a.occurredAt - b.occurredAt;
      return a.fingerprint.localeCompare(b.fingerprint);
    });

  const decisions = new Map<string, AlertDecision>();
  let alertsToday = input.context.alertsToday;

  for (const finding of candidates) {
    const decision = evaluateAlert(finding, input.states[finding.fingerprint], {
      ...input.context,
      alertsToday,
    });
    decisions.set(finding.fingerprint, decision);
    if (decision.alert) alertsToday += 1;
  }

  return input.findings.map(
    (finding) =>
      decisions.get(finding.fingerprint) ?? {
        finding,
        reason: 'not-actionable',
        alert: false,
      }
  );
}
