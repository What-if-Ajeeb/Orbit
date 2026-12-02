import { calendarSearch, gmailMessageMeta, gmailSearch } from '../connections/api';
import { ConnectionError } from '../connections/types';
import { findingFingerprint, findingPriority, localDayKey } from './rules';
import type { MonitorFinding, MonitorSourceStatus } from './types';
import type { SourceScan } from './sources';

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const GMAIL_QUERY =
  'is:unread category:primary -in:spam -in:trash newer_than:7d';
const GMAIL_MAX_MESSAGES = 6;
const CALENDAR_WINDOW_MS = DAY_MS;

export type GmailMeta = {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  date: string;
  internalDate: number | null;
  labelIds: string[];
};

export type CalendarEventInput = {
  id: string;
  summary: string;
  start: string;
  location: string;
  htmlLink: string;
};

function clean(value: string, max: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseStart(value: string): number | null {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])).getTime();
  }

  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Provider-supplied metadata only; message bodies never enter monitoring. */
export function buildGmailFindings(messages: readonly GmailMeta[], now: number): MonitorFinding[] {
  const newestByThread = new Map<string, { message: GmailMeta; occurredAt: number }>();

  for (const message of messages) {
    if (!message.threadId) continue;
    if (message.labelIds.length > 0 && !message.labelIds.includes('UNREAD')) continue;

    const parsedDate = Date.parse(message.date);
    const occurredAt =
      message.internalDate ?? (Number.isFinite(parsedDate) ? parsedDate : now);
    const existing = newestByThread.get(message.threadId);

    if (!existing || occurredAt > existing.occurredAt) {
      newestByThread.set(message.threadId, { message, occurredAt });
    }
  }

  return Array.from(newestByThread.values())
    .sort((a, b) => b.occurredAt - a.occurredAt)
    .slice(0, GMAIL_MAX_MESSAGES)
    .map(({ message, occurredAt }) => {
      const from = clean(message.from, 120);
      const subject = clean(message.subject, 160);
      return {
        fingerprint: findingFingerprint('gmail', message.threadId, 'unread'),
        source: 'gmail' as const,
        kind: 'unread' as const,
        itemId: message.threadId,
        title: subject || (from ? `Unread mail from ${from}` : 'Unread email'),
        detail: from ? `From ${from}` : undefined,
        sourceRef: message.id,
        occurredAt,
        priority: 45,
        deepLink: `https://mail.google.com/mail/u/0/#inbox/${encodeURIComponent(message.threadId)}`,
      };
    });
}

export function buildCalendarFindings(
  events: readonly CalendarEventInput[],
  now: number
): MonitorFinding[] {
  const seen = new Set<string>();
  const findings: MonitorFinding[] = [];

  for (const event of events) {
    if (!event.id || seen.has(event.id)) continue;
    const start = parseStart(event.start);
    if (start == null) continue;
    // A date-only event covers the whole local day, so it stays relevant even
    // after its midnight start time has passed.
    const allDay = /^\d{4}-\d{2}-\d{2}$/.test(event.start.trim());
    const allDayToday = allDay && localDayKey(start) === localDayKey(now);
    if (start < now - 30 * MINUTE_MS && !allDayToday) continue;
    if (start > now + CALENDAR_WINDOW_MS) continue;
    seen.add(event.id);

    const finding: MonitorFinding = {
      fingerprint: findingFingerprint('calendar', event.id, 'event'),
      source: 'calendar',
      kind: 'event',
      itemId: event.id,
      title: clean(event.summary, 160) || 'Calendar event',
      detail: clean(event.location, 120) || undefined,
      sourceRef: event.id,
      occurredAt: start,
      deepLink: /^https:\/\//.test(event.htmlLink) ? event.htmlLink : '/connections',
    };

    findings.push({ ...finding, priority: findingPriority(finding, now) });
  }

  return findings.sort((a, b) => a.occurredAt - b.occurredAt);
}

function statusForError(
  source: 'calendar' | 'gmail',
  error: unknown,
  now: number
): MonitorSourceStatus {
  const label = source === 'calendar' ? 'Google Calendar' : 'Gmail';

  if (error instanceof ConnectionError) {
    switch (error.kind) {
      case 'unauthorized':
        return {
          source,
          state: 'disconnected',
          detail: `Connect ${label} in Connections to monitor it.`,
          checkedAt: now,
        };
      case 'not_configured':
        return {
          source,
          state: 'unavailable',
          detail: 'Google sign-in is not configured in this build.',
          checkedAt: now,
        };
      case 'expired':
      case 'reauthorization_required':
        return {
          source,
          state: 'disconnected',
          detail: `Reconnect ${label}; the saved sign-in expired.`,
          checkedAt: now,
        };
      case 'forbidden':
        return {
          source,
          state: 'error',
          detail: `Google denied read access for ${label}. Reconnect and grant the read scope.`,
          checkedAt: now,
        };
      case 'rate_limited':
        return {
          source,
          state: 'error',
          detail: 'The provider is rate limiting Orbit. It will retry on the next scan.',
          checkedAt: now,
        };
      case 'network':
        return {
          source,
          state: 'error',
          detail: 'The provider could not be reached. Existing items were kept.',
          checkedAt: now,
        };
      case 'storage':
        return {
          source,
          state: 'error',
          detail: 'The saved sign-in could not be read on this device.',
          checkedAt: now,
        };
      default:
        return {
          source,
          state: 'error',
          detail: `${label} returned an error. Existing items were kept.`,
          checkedAt: now,
        };
    }
  }

  return {
    source,
    state: 'error',
    detail: `${label} scan failed. Existing items were kept.`,
    checkedAt: now,
  };
}

export async function scanGmailSource(userId: number, now: number): Promise<SourceScan> {
  try {
    const listed = await gmailSearch(userId, {
      query: GMAIL_QUERY,
      limit: GMAIL_MAX_MESSAGES,
    });
    const ids = Array.isArray(listed.messages)
      ? listed.messages
          .map((item) => asString(asRecord(item)?.id))
          .filter(Boolean)
          .slice(0, GMAIL_MAX_MESSAGES)
      : [];

    if (ids.length === 0) {
      return {
        findings: [],
        status: {
          source: 'gmail',
          state: 'ready',
          detail: 'Connected; no unread primary mail in the last 7 days.',
          checkedAt: now,
        },
        complete: true,
      };
    }

    const settled = await Promise.allSettled(
      ids.map((id) => gmailMessageMeta(userId, id))
    );
    const messages: GmailMeta[] = [];
    let firstFailure: unknown = null;

    for (const result of settled) {
      if (result.status === 'fulfilled') {
        messages.push(result.value);
      } else if (firstFailure == null) {
        firstFailure = result.reason;
      }
    }

    if (messages.length === 0 && firstFailure != null) throw firstFailure;

    const findings = buildGmailFindings(messages, now);
    const partial = messages.length < ids.length;

    return {
      findings,
      status: {
        source: 'gmail',
        state: 'ready',
        detail: partial
          ? `Connected; ${findings.length} unread thread${
              findings.length === 1 ? '' : 's'
            } read, but some messages could not be checked.`
          : `Connected; ${findings.length} unread thread${
              findings.length === 1 ? '' : 's'
            } from the last 7 days.`,
        checkedAt: now,
      },
      // A partial read is not authoritative. Existing items stay open so a
      // transient provider failure never hides mail the user still needs.
      complete: !partial,
    };
  } catch (error) {
    return { findings: [], status: statusForError('gmail', error, now) };
  }
}

export async function scanCalendarSource(userId: number, now: number): Promise<SourceScan> {
  try {
    const listed = await calendarSearch(userId, {
      timeMin: new Date(now - 30 * MINUTE_MS).toISOString(),
      timeMax: new Date(now + CALENDAR_WINDOW_MS).toISOString(),
      limit: 15,
    });
    const events: CalendarEventInput[] = Array.isArray(listed.events)
      ? listed.events
          .map((item) => {
            const record = asRecord(item);
            return {
              id: asString(record?.id),
              summary: asString(record?.summary),
              start: asString(record?.start),
              location: asString(record?.location),
              htmlLink: asString(record?.htmlLink),
            };
          })
          .filter((event) => Boolean(event.id && event.start))
      : [];

    const findings = buildCalendarFindings(events, now);

    return {
      findings,
      status: {
        source: 'calendar',
        state: 'ready',
        detail:
          findings.length === 0
            ? 'Connected; no events in the next 24 hours.'
            : `Connected; ${findings.length} event${
                findings.length === 1 ? '' : 's'
              } in the next 24 hours.`,
        checkedAt: now,
      },
    };
  } catch (error) {
    return { findings: [], status: statusForError('calendar', error, now) };
  }
}
