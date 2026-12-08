import { localDayKey } from '@/engine/monitoring/rules';
import type { MonitorFinding, MonitorItemState } from '@/engine/monitoring/types';

export type MonitorLogEntry = {
  fingerprint: string;
  title: string;
  source: MonitorFinding['source'];
  state: 'open' | 'snoozed' | 'alerted';
  detail: string;
};

export type MonitorRunRow = {
  id?: number;
  startedAt: number;
  foundCount: number;
  sources: readonly string[];
  error: string | null;
};

export function formatLocalClock(value: number): string {
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function formatRelativeTime(value: number, now: number): string {
  const delta = now - value;

  if (delta < 0) {
    const minutes = Math.max(0, Math.round(-delta / 60_000));
    if (minutes < 1) return 'just now';
    if (minutes < 60) return `in ${minutes} min`;

    const hours = Math.round(minutes / 60);
    if (hours < 24) return `in ${hours} h`;

    const days = Math.round(hours / 24);
    return days === 1 ? 'tomorrow' : `in ${days} days`;
  }

  const minutes = Math.round(delta / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;

  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

function safeSourcesJson(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string').slice(0, 5);
  } catch {
    return [];
  }
}

export function toMonitorRunRow(input: {
  startedAt: number;
  sourcesJson: string;
  foundCount: number;
  error: string | null;
}): MonitorRunRow {
  return {
    startedAt: input.startedAt,
    foundCount: input.foundCount,
    sources: safeSourcesJson(input.sourcesJson),
    error: input.error,
  };
}

export function toMonitorLogEntry(input: {
  finding: MonitorFinding;
  state: MonitorItemState;
  now: number;
}): MonitorLogEntry {
  const { finding, state, now } = input;
  const title =
    finding.title.trim() ||
    (finding.source === 'tasks'
      ? 'Task'
      : finding.source === 'agent'
        ? 'Agent task'
        : 'Chat');

  const status = state.snoozedUntil != null && now < state.snoozedUntil ? 'snoozed' : 'open';
  const detail =
    status === 'snoozed'
      ? `Snoozed until ${formatLocalClock(state.snoozedUntil as number)}`
      : state.lastAlertedAt != null
        ? `Alerted ${formatRelativeTime(state.lastAlertedAt, now)}`
        : `First seen ${formatRelativeTime(state.firstSeenAt ?? now, now)}`;

  return {
    fingerprint: finding.fingerprint,
    title,
    source: finding.source,
    state: state.lastAlertedAt != null && status === 'open' ? 'alerted' : status,
    detail,
  };
}

export function localDateLabel(value: number): string {
  return localDayKey(value);
}
