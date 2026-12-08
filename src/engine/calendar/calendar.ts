import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const CALENDAR_TITLE_MAX = 200;
export const CALENDAR_NOTES_MAX = 5_000;
export const CALENDAR_LOCATION_MAX = 500;
export const CALENDAR_MAX_DURATION_MS = 366 * DAY_MS;
export const CALENDAR_SEARCH_LIMIT = 50;

export type CalendarEventSource = 'orbit' | 'agent' | 'ics';

export type CalendarEvent = {
  id: string;
  userId: number;
  title: string;
  notes: string | null;
  location: string | null;
  /** UTC milliseconds for timed events; UTC midnight of the local date for all-day events. */
  startAt: number;
  /** Exclusive end, matching start_at's representation. */
  endAt: number;
  allDay: boolean;
  timezone: string;
  remindMinutes: number | null;
  notificationId: string | null;
  rrule: string | null;
  source: CalendarEventSource;
  externalUid: string | null;
  createdAt: number;
  updatedAt: number;
};

export const CALENDAR_MAX_OCCURRENCES = 500;

export type CalendarRecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export type CalendarRecurrence = {
  freq: CalendarRecurrenceFrequency;
  interval: number;
  count: number | null;
  /** Inclusive UTC cutoff in milliseconds. */
  until: number | null;
  /** Weekday numbers (0 = Sunday) used by WEEKLY rules. */
  byDay: number[];
};

export type CalendarOccurrence = {
  startAt: number;
  endAt: number;
};

export type CalendarOccurrenceExpansion = {
  occurrences: CalendarOccurrence[];
  truncated: boolean;
};

type CalendarEventRow = {
  id: string;
  user_id: number;
  title: string;
  notes: string | null;
  location: string | null;
  start_at: number;
  end_at: number;
  all_day: number;
  timezone: string;
  remind_minutes: number | null;
  notification_id: string | null;
  rrule: string | null;
  source: string;
  external_uid: string | null;
  created_at: number;
  updated_at: number;
};

export class CalendarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CalendarError';
  }
}

const EVENT_COLUMNS = `
  id, user_id, title, notes, location, start_at, end_at, all_day, timezone,
  remind_minutes, notification_id, rrule, source, external_uid, created_at,
  updated_at
`;

function normalizeSource(value: string | null | undefined): CalendarEventSource {
  return value === 'agent' || value === 'ics' ? value : 'orbit';
}

function toCalendarEvent(row: CalendarEventRow): CalendarEvent {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    notes: row.notes,
    location: row.location,
    startAt: row.start_at,
    endAt: row.end_at,
    allDay: row.all_day === 1,
    timezone: row.timezone,
    remindMinutes: row.remind_minutes,
    notificationId: row.notification_id,
    rrule: row.rrule,
    source: normalizeSource(row.source),
    externalUid: row.external_uid,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getDeviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  const value = timeZone.trim();

  if (!value) {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(timeZone: string | null | undefined): string {
  const value = timeZone?.trim();

  if (value) {
    if (!isValidTimeZone(value)) {
      throw new CalendarError(`Unknown timezone: ${value}.`);
    }

    return value;
  }

  return getDeviceTimeZone();
}

type DateParts = { year: number; month: number; day: number };

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDateParts(value: string): DateParts | null {
  const match = DATE_KEY_RE.exec(value.trim());

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/** Validates a floating calendar date and returns its canonical YYYY-MM-DD form. */
export function normalizeDateKey(value: string): string | null {
  const parts = parseDateParts(value);
  return parts ? formatDateKeyParts(parts) : null;
}

function formatDateKeyParts(parts: DateParts): string {
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(
    2,
    '0'
  )}-${String(parts.day).padStart(2, '0')}`;
}

/** UTC midnight for an all-day date. */
export function dateKeyToUtcStart(value: string): number {
  const parts = parseDateParts(value);

  if (!parts) {
    throw new CalendarError('Date must be a valid YYYY-MM-DD value.');
  }

  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

export function utcStartToDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  return formatDateKeyParts({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
}

export function addDaysToDateKey(value: string, days: number): string {
  const start = dateKeyToUtcStart(value);
  return utcStartToDateKey(start + days * DAY_MS);
}

/** Local calendar date in an IANA timezone, e.g. 2026-11-20. */
export function timeZoneDateKey(timestamp: number, timeZone: string): string {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const values: Record<string, string> = {};

  for (const part of formatter.formatToParts(new Date(timestamp))) {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  }

  return `${values.year}-${values.month}-${values.day}`;
}

function timeZoneParts(timestamp: number, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const values: Record<string, number> = {};

  for (const part of formatter.formatToParts(new Date(timestamp))) {
    if (part.type !== 'literal') {
      values[part.type] = Number(part.value);
    }
  }

  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
  };
}

/** Wall-clock parts for a timestamp in an IANA timezone. */
export function zonedDateTimeParts(
  timestamp: number,
  timeZone: string
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  return timeZoneParts(timestamp, timeZone);
}

function dateTimeOffsetMs(timestamp: number, timeZone: string): number {
  const parts = timeZoneParts(timestamp, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );

  return asUtc - Math.floor(timestamp / 1000) * 1000;
}

/** Converts a wall-clock time in an IANA zone to UTC milliseconds. */
export function zonedDateTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const normalized = new Date(asUtc);

  if (
    ![year, month, day, hour, minute, second].every(Number.isInteger) ||
    month < 1 ||
    month > 12 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59 ||
    normalized.getUTCFullYear() !== year ||
    normalized.getUTCMonth() !== month - 1 ||
    normalized.getUTCDate() !== day
  ) {
    return Number.NaN;
  }

  const firstOffset = dateTimeOffsetMs(asUtc, timeZone);
  let timestamp = asUtc - firstOffset;
  const secondOffset = dateTimeOffsetMs(timestamp, timeZone);

  if (secondOffset !== firstOffset) {
    timestamp = asUtc - secondOffset;
  }

  return timestamp;
}

const WEEKDAY_CODES: readonly string[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WEEKDAY_ORDER: readonly string[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

function formatUntil(until: number): string {
  return new Date(until)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function formatRecurrenceRule(rule: CalendarRecurrence): string {
  const chunks = [`FREQ=${rule.freq}`];

  if (rule.interval !== 1) {
    chunks.push(`INTERVAL=${rule.interval}`);
  }

  if (rule.byDay.length > 0) {
    chunks.push(`BYDAY=${rule.byDay.map((day) => WEEKDAY_CODES[day]).join(',')}`);
  }

  if (rule.count !== null) {
    chunks.push(`COUNT=${rule.count}`);
  }

  if (rule.until !== null) {
    chunks.push(`UNTIL=${formatUntil(rule.until)}`);
  }

  return chunks.join(';');
}

/**
 * Parses the supported RRULE subset: FREQ, INTERVAL, COUNT, UNTIL and weekly
 * BYDAY. Unsupported options fail instead of silently producing a different
 * schedule.
 */
export function parseRecurrenceRule(value: string): CalendarRecurrence {
  const text = value.trim().replace(/^RRULE:/i, '').trim();

  if (!text) {
    throw new CalendarError('Recurrence rule is empty.');
  }

  const fields = new Map<string, string>();

  for (const chunk of text.split(';')) {
    if (!chunk.trim()) {
      continue;
    }

    const separator = chunk.indexOf('=');

    if (separator <= 0) {
      throw new CalendarError('Recurrence rule must use KEY=VALUE pairs.');
    }

    const key = chunk.slice(0, separator).trim().toUpperCase();
    const fieldValue = chunk.slice(separator + 1).trim().toUpperCase();

    if (!fieldValue) {
      throw new CalendarError(`Recurrence ${key} needs a value.`);
    }

    if (fields.has(key)) {
      throw new CalendarError(`Recurrence ${key} is repeated.`);
    }

    fields.set(key, fieldValue);
  }

  const allowed = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY']);

  for (const key of fields.keys()) {
    if (!allowed.has(key)) {
      throw new CalendarError(`Unsupported recurrence option: ${key}.`);
    }
  }

  const freq = fields.get('FREQ');

  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') {
    throw new CalendarError('Recurrence FREQ must be DAILY, WEEKLY, MONTHLY or YEARLY.');
  }

  const intervalText = fields.get('INTERVAL') ?? '1';

  if (!/^\d+$/.test(intervalText)) {
    throw new CalendarError('Recurrence INTERVAL must be a whole number.');
  }

  const interval = Number(intervalText);

  if (interval < 1 || interval > 1_000) {
    throw new CalendarError('Recurrence INTERVAL must be between 1 and 1000.');
  }

  const countText = fields.get('COUNT');
  let count: number | null = null;

  if (countText !== undefined) {
    if (!/^\d+$/.test(countText)) {
      throw new CalendarError('Recurrence COUNT must be a whole number.');
    }

    count = Number(countText);

    if (count < 1 || count > CALENDAR_MAX_OCCURRENCES) {
      throw new CalendarError(
        `Recurrence COUNT must be between 1 and ${CALENDAR_MAX_OCCURRENCES}.`
      );
    }
  }

  const untilText = fields.get('UNTIL');
  let until: number | null = null;

  if (untilText !== undefined) {
    const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(untilText);

    if (dateOnly) {
      const key = `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`;
      until = dateKeyToUtcStart(key) + DAY_MS - 1;
    } else {
      const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(untilText);

      if (compact) {
        const [year, month, day, hour, minute, second] = compact
          .slice(1)
          .map((part) => Number(part));
        const timestamp = Date.UTC(year!, month! - 1, day!, hour!, minute!, second!);
        const date = new Date(timestamp);

        if (
          date.getUTCFullYear() !== year ||
          date.getUTCMonth() !== month! - 1 ||
          date.getUTCDate() !== day ||
          date.getUTCHours() !== hour ||
          date.getUTCMinutes() !== minute ||
          date.getUTCSeconds() !== second
        ) {
          throw new CalendarError('Recurrence UNTIL must be a valid date.');
        }

        until = timestamp;
      } else {
        const parsed = Date.parse(untilText);

        if (Number.isNaN(parsed)) {
          throw new CalendarError('Recurrence UNTIL must be a valid date.');
        }

        until = parsed;
      }
    }
  }

  if (count !== null && until !== null) {
    throw new CalendarError('Recurrence cannot use both COUNT and UNTIL.');
  }

  const byDayText = fields.get('BYDAY');
  const byDay: number[] = [];

  if (byDayText !== undefined) {
    if (freq !== 'WEEKLY') {
      throw new CalendarError('BYDAY is only supported for WEEKLY recurrence.');
    }

    for (const token of byDayText.split(',')) {
      const code = token.trim();
      const day = WEEKDAY_CODES.indexOf(code);

      if (day < 0) {
        throw new CalendarError(`Unknown BYDAY value: ${code || '(empty)'}.`);
      }

      if (!byDay.includes(day)) {
        byDay.push(day);
      }
    }

    byDay.sort(
      (a, b) => WEEKDAY_ORDER.indexOf(WEEKDAY_CODES[a]!) - WEEKDAY_ORDER.indexOf(WEEKDAY_CODES[b]!)
    );
  }

  return { freq, interval, count, until, byDay };
}

export function normalizeRecurrenceRule(value: string): string {
  return formatRecurrenceRule(parseRecurrenceRule(value));
}

function weekdayOfDateKey(dateKey: string): number {
  return new Date(dateKeyToUtcStart(dateKey)).getUTCDay();
}

function mondayIndex(weekday: number): number {
  return (weekday + 6) % 7;
}

function weekStartUtc(dateKey: string): number {
  return dateKeyToUtcStart(dateKey) - mondayIndex(weekdayOfDateKey(dateKey)) * DAY_MS;
}

type OccurrenceFactory = (dateKey: string) => number;

function occurrenceFactory(event: CalendarEvent): OccurrenceFactory {
  if (event.allDay) {
    return (dateKey) => dateKeyToUtcStart(dateKey);
  }

  const parts = timeZoneParts(event.startAt, event.timezone);
  return (dateKey) => {
    const date = parseDateParts(dateKey);

    if (!date) {
      return Number.NaN;
    }

    return zonedDateTimeToUtcMs(
      date.year,
      date.month,
      date.day,
      parts.hour,
      parts.minute,
      parts.second,
      event.timezone
    );
  };
}

/**
 * Expands a recurring event into occurrences that overlap the requested
 * window. Iteration starts near the window when COUNT is absent, and every
 * series is capped at 500 occurrences.
 */
export function expandCalendarOccurrences(
  event: CalendarEvent,
  options: { from: number; to: number; max?: number }
): CalendarOccurrenceExpansion {
  const from = Math.trunc(options.from);
  const to = Math.trunc(options.to);
  const max = Math.min(
    Math.max(Math.trunc(options.max ?? CALENDAR_MAX_OCCURRENCES), 1),
    CALENDAR_MAX_OCCURRENCES
  );

  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    return { occurrences: [], truncated: false };
  }

  if (!event.rrule) {
    return {
      occurrences:
        event.endAt > from && event.startAt < to
          ? [{ startAt: event.startAt, endAt: event.endAt }]
          : [],
      truncated: false,
    };
  }

  const rule = parseRecurrenceRule(event.rrule);
  const duration = event.endAt - event.startAt;
  const baseDateKey = event.allDay
    ? utcStartToDateKey(event.startAt)
    : timeZoneDateKey(event.startAt, event.timezone);
  const baseDateUtc = dateKeyToUtcStart(baseDateKey);
  const makeStart = occurrenceFactory(event);
  const occurrences: CalendarOccurrence[] = [];
  let generated = 0;
  let truncated = false;

  const consider = (dateKey: string): boolean => {
    const startAt = makeStart(dateKey);

    if (!Number.isFinite(startAt)) {
      return true;
    }

    if (rule.until !== null && startAt > rule.until) {
      return false;
    }

    if (startAt >= to) {
      return false;
    }

    generated += 1;

    if (generated > max) {
      truncated = true;
      return false;
    }

    const endAt = startAt + duration;

    if (endAt > from) {
      occurrences.push({ startAt, endAt });
    }

    return rule.count === null || generated < rule.count;
  };

  const fromDateKey = event.allDay
    ? utcStartToDateKey(from - DAY_MS)
    : timeZoneDateKey(from - DAY_MS, event.timezone);
  const diffDays = Math.floor(
    (dateKeyToUtcStart(fromDateKey) - baseDateUtc) / DAY_MS
  );
  const baseParts = parseDateParts(baseDateKey)!;
  const baseMonthIndex = baseParts.year * 12 + baseParts.month - 1;
  const fromParts = parseDateParts(fromDateKey)!;
  const fromMonthIndex = fromParts.year * 12 + fromParts.month - 1;
  const diffMonths = fromMonthIndex - baseMonthIndex;
  const diffYears = fromParts.year - baseParts.year;
  const iterationLimit = 10_000;

  if (rule.freq === 'DAILY') {
    const startIndex =
      rule.count === null
        ? Math.max(0, (Math.floor(diffDays / rule.interval) - 1) * rule.interval)
        : 0;

    for (let offset = startIndex, steps = 0; steps < iterationLimit; offset += rule.interval, steps += 1) {
      if (!consider(addDaysToDateKey(baseDateKey, offset))) {
        break;
      }
    }
  } else if (rule.freq === 'WEEKLY') {
    const byDay = rule.byDay.length > 0 ? rule.byDay : [weekdayOfDateKey(baseDateKey)];
    const orderedDays = [...byDay].sort(
      (a, b) => mondayIndex(a) - mondayIndex(b)
    );
    const baseWeek = weekStartUtc(baseDateKey);
    const fromWeek = weekStartUtc(fromDateKey);
    const diffWeeks = Math.round((fromWeek - baseWeek) / (7 * DAY_MS));
    const startWeek =
      rule.count === null
        ? Math.max(0, (Math.floor(diffWeeks / rule.interval) - 1) * rule.interval)
        : 0;

    outer: for (
      let week = startWeek, steps = 0;
      steps < iterationLimit;
      week += rule.interval, steps += 1
    ) {
      for (const weekday of orderedDays) {
        const dateKey = utcStartToDateKey(
          baseWeek + (week * 7 + mondayIndex(weekday)) * DAY_MS
        );

        if (dateKey < baseDateKey) {
          continue;
        }

        if (!consider(dateKey)) {
          break outer;
        }
      }
    }
  } else if (rule.freq === 'MONTHLY') {
    const startIndex =
      rule.count === null
        ? Math.max(0, (Math.floor(diffMonths / rule.interval) - 1) * rule.interval)
        : 0;

    for (
      let offset = startIndex, steps = 0;
      steps < iterationLimit;
      offset += rule.interval, steps += 1
    ) {
      const monthIndex = baseMonthIndex + offset;
      const year = Math.floor(monthIndex / 12);
      const month = (monthIndex % 12) + 1;
      const candidate = new Date(Date.UTC(year, month - 1, baseParts.day));

      if (
        candidate.getUTCFullYear() !== year ||
        candidate.getUTCMonth() !== month - 1 ||
        candidate.getUTCDate() !== baseParts.day
      ) {
        continue;
      }

      if (!consider(formatDateKeyParts({ year, month, day: baseParts.day }))) {
        break;
      }
    }
  } else {
    const startIndex =
      rule.count === null
        ? Math.max(0, (Math.floor(diffYears / rule.interval) - 1) * rule.interval)
        : 0;

    for (
      let offset = startIndex, steps = 0;
      steps < iterationLimit;
      offset += rule.interval, steps += 1
    ) {
      const year = baseParts.year + offset;
      const candidate = new Date(Date.UTC(year, baseParts.month - 1, baseParts.day));

      if (
        candidate.getUTCFullYear() !== year ||
        candidate.getUTCMonth() !== baseParts.month - 1 ||
        candidate.getUTCDate() !== baseParts.day
      ) {
        continue;
      }

      if (!consider(formatDateKeyParts({ year, month: baseParts.month, day: baseParts.day }))) {
        break;
      }
    }
  }

  return {
    occurrences: occurrences.sort((a, b) => a.startAt - b.startAt),
    truncated,
  };
}

export function nextCalendarOccurrence(
  event: CalendarEvent,
  options: { from?: number; to?: number; max?: number } = {}
): CalendarOccurrence | null {
  const from = options.from ?? Date.now();
  const to = options.to ?? from + 10 * 366 * DAY_MS;

  return (
    expandCalendarOccurrences(event, { from, to, max: options.max }).occurrences[0] ?? null
  );
}

const LOCAL_DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;

/**
 * Parses a tool-supplied instant. A timestamp with an explicit offset or `Z`
 * keeps its exact moment; a bare local datetime is interpreted in the event's
 * timezone (the device zone by default).
 */
export function parseCalendarInstant(
  value: unknown,
  timeZone: string
): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1_000_000_000_000 ? Math.trunc(value * 1000) : Math.trunc(value);
  }

  if (typeof value !== 'string') {
    return null;
  }

  const text = value.trim();

  if (!text) {
    return null;
  }

  if (/^\d{10}$/.test(text) || /^\d{13}$/.test(text)) {
    const numeric = Number(text);
    return numeric < 1_000_000_000_000 ? numeric * 1000 : numeric;
  }

  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const parsed = Date.parse(text);
    return Number.isNaN(parsed) ? null : parsed;
  }

  const match = LOCAL_DATE_TIME_RE.exec(text);

  if (match) {
    const parsed = zonedDateTimeToUtcMs(
      Number(match[1]),
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
      Number(match[5]),
      match[6] ? Number(match[6]) : 0,
      timeZone
    );
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (parseDateParts(text)) {
    return dateKeyToUtcStart(text);
  }

  const parsed = Date.parse(text.includes(' ') && !text.includes('T') ? text.replace(' ', 'T') : text);
  return Number.isNaN(parsed) ? null : parsed;
}

function normalizeTitle(value: string): string {
  const title = value.replace(/\s+/g, ' ').trim();

  if (!title) {
    throw new CalendarError('Event title is required.');
  }

  if (title.length > CALENDAR_TITLE_MAX) {
    throw new CalendarError(`Event title must be ${CALENDAR_TITLE_MAX} characters or fewer.`);
  }

  return title;
}

function normalizeOptionalText(
  value: string | null | undefined,
  max: number,
  label: string
): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  const text = value.trim();

  if (!text) {
    return null;
  }

  if (text.length > max) {
    throw new CalendarError(`${label} must be ${max} characters or fewer.`);
  }

  return text;
}

function normalizeRemindMinutes(value: number | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (!Number.isInteger(value) || value < 0) {
    throw new CalendarError('remind_minutes must be a non-negative whole number.');
  }

  if (value > 60 * 24 * 30) {
    throw new CalendarError('remind_minutes cannot be more than 30 days before the event.');
  }

  return value;
}

function validateRange(startAt: number, endAt: number): void {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) {
    throw new CalendarError('Event start and end must be valid timestamps.');
  }

  if (endAt < startAt) {
    throw new CalendarError('Event end must be after the start.');
  }

  if (endAt - startAt > CALENDAR_MAX_DURATION_MS) {
    throw new CalendarError('An event cannot be longer than 366 days.');
  }
}

function createCalendarEventId(): string {
  const cryptoObject = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;

  if (cryptoObject?.randomUUID) {
    return cryptoObject.randomUUID();
  }

  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function getCalendarEvent(
  db: SQLiteDatabase,
  userId: number,
  eventId: string
): Promise<CalendarEvent | null> {
  const row = await db.getFirstAsync<CalendarEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM calendar_events WHERE id = ? AND user_id = ?`,
    eventId,
    userId
  );

  return row ? toCalendarEvent(row) : null;
}

export type CreateCalendarEventInput = {
  title: string;
  notes?: string | null;
  location?: string | null;
  startAt: number;
  endAt?: number | null;
  allDay?: boolean;
  timezone?: string | null;
  remindMinutes?: number | null;
  rrule?: string | null;
  source?: CalendarEventSource;
  externalUid?: string | null;
};

type PreparedCalendarEvent = {
  id: string;
  userId: number;
  title: string;
  notes: string | null;
  location: string | null;
  startAt: number;
  endAt: number;
  allDay: boolean;
  timezone: string;
  remindMinutes: number | null;
  rrule: string | null;
  source: CalendarEventSource;
  externalUid: string | null;
  createdAt: number;
  updatedAt: number;
};

function prepareCalendarEvent(
  userId: number,
  input: CreateCalendarEventInput,
  now: number
): PreparedCalendarEvent {
  const title = normalizeTitle(input.title);
  const allDay = input.allDay === true;
  const timezone = resolveTimeZone(input.timezone);
  const startAt = Math.trunc(input.startAt);
  const endAt = Math.trunc(input.endAt ?? startAt + (allDay ? DAY_MS : HOUR_MS));

  validateRange(startAt, endAt);

  if (allDay && (startAt % DAY_MS !== 0 || endAt % DAY_MS !== 0)) {
    throw new CalendarError('All-day events must use UTC midnight dates.');
  }

  return {
    id: createCalendarEventId(),
    userId,
    title,
    notes: normalizeOptionalText(input.notes, CALENDAR_NOTES_MAX, 'Notes'),
    location: normalizeOptionalText(input.location, CALENDAR_LOCATION_MAX, 'Location'),
    startAt,
    endAt,
    allDay,
    timezone,
    remindMinutes: normalizeRemindMinutes(input.remindMinutes),
    rrule: input.rrule ? normalizeRecurrenceRule(input.rrule) : null,
    source: normalizeSource(input.source),
    externalUid: normalizeOptionalText(input.externalUid, 500, 'External UID'),
    createdAt: now,
    updatedAt: now,
  };
}

const INSERT_EVENT_SQL = `
  INSERT INTO calendar_events
    (id, user_id, title, notes, location, start_at, end_at, all_day,
     timezone, remind_minutes, notification_id, rrule, source,
     external_uid, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)
`;

export async function createCalendarEvent(
  db: SQLiteDatabase,
  userId: number,
  input: CreateCalendarEventInput
): Promise<CalendarEvent> {
  const prepared = prepareCalendarEvent(userId, input, Date.now());

  await runInTransaction(db, async () => {
    await db.runAsync(
      INSERT_EVENT_SQL,
      prepared.id,
      prepared.userId,
      prepared.title,
      prepared.notes,
      prepared.location,
      prepared.startAt,
      prepared.endAt,
      prepared.allDay ? 1 : 0,
      prepared.timezone,
      prepared.remindMinutes,
      prepared.rrule,
      prepared.source,
      prepared.externalUid,
      prepared.createdAt,
      prepared.updatedAt
    );
  });

  const created = await getCalendarEvent(db, userId, prepared.id);

  if (!created) {
    throw new CalendarError('Could not save the event.');
  }

  return created;
}

export type CreateCalendarEventsResult = {
  created: CalendarEvent[];
  /** Rows ignored because their external UID already exists. */
  skipped: number;
};

/**
 * Bulk insert used by imports. Duplicate external UIDs are skipped instead of
 * failing the whole batch, and all rows commit in one transaction.
 */
export async function createCalendarEvents(
  db: SQLiteDatabase,
  userId: number,
  inputs: CreateCalendarEventInput[]
): Promise<CreateCalendarEventsResult> {
  const now = Date.now();
  const prepared = inputs.map((input) => prepareCalendarEvent(userId, input, now));
  const created: CalendarEvent[] = [];
  let skipped = 0;

  await runInTransaction(db, async () => {
    for (const event of prepared) {
      const result = await db.runAsync(
        `INSERT OR IGNORE INTO calendar_events
           (id, user_id, title, notes, location, start_at, end_at, all_day,
            timezone, remind_minutes, notification_id, rrule, source,
            external_uid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
        event.id,
        event.userId,
        event.title,
        event.notes,
        event.location,
        event.startAt,
        event.endAt,
        event.allDay ? 1 : 0,
        event.timezone,
        event.remindMinutes,
        event.rrule,
        event.source,
        event.externalUid,
        event.createdAt,
        event.updatedAt
      );

      if (result.changes > 0) {
        created.push({ ...event, notificationId: null });
      } else {
        skipped += 1;
      }
    }
  });

  return { created, skipped };
}

export type UpdateCalendarEventInput = {
  title?: string;
  notes?: string | null;
  location?: string | null;
  startAt?: number;
  endAt?: number | null;
  allDay?: boolean;
  timezone?: string | null;
  remindMinutes?: number | null;
  rrule?: string | null;
  notificationId?: string | null;
};

export async function updateCalendarEvent(
  db: SQLiteDatabase,
  userId: number,
  eventId: string,
  input: UpdateCalendarEventInput
): Promise<CalendarEvent> {
  const existing = await getCalendarEvent(db, userId, eventId);

  if (!existing) {
    throw new CalendarError('Event not found.');
  }

  const assignments: string[] = [];
  const values: (string | number | null)[] = [];

  if (input.title !== undefined) {
    assignments.push('title = ?');
    values.push(normalizeTitle(input.title));
  }

  if (input.notes !== undefined) {
    assignments.push('notes = ?');
    values.push(normalizeOptionalText(input.notes, CALENDAR_NOTES_MAX, 'Notes'));
  }

  if (input.location !== undefined) {
    assignments.push('location = ?');
    values.push(
      normalizeOptionalText(input.location, CALENDAR_LOCATION_MAX, 'Location')
    );
  }

  if (input.timezone !== undefined) {
    assignments.push('timezone = ?');
    values.push(resolveTimeZone(input.timezone));
  }

  if (input.remindMinutes !== undefined) {
    assignments.push('remind_minutes = ?');
    values.push(normalizeRemindMinutes(input.remindMinutes));
  }

  if (input.rrule !== undefined) {
    assignments.push('rrule = ?');
    values.push(input.rrule ? normalizeRecurrenceRule(input.rrule) : null);
  }

  if (input.notificationId !== undefined) {
    assignments.push('notification_id = ?');
    values.push(input.notificationId);
  }

  const allDay =
    input.allDay === undefined ? existing.allDay : input.allDay === true;
  const startAt =
    input.startAt === undefined ? existing.startAt : Math.trunc(input.startAt);
  const defaultDuration = allDay ? DAY_MS : HOUR_MS;
  let endAt =
    typeof input.endAt === 'number'
      ? Math.trunc(input.endAt)
      : input.startAt === undefined
        ? existing.endAt
        : startAt + (existing.endAt - existing.startAt);

  // An explicit null or an all-day switch resets to the natural duration so a
  // timed event never becomes an invalid non-midnight all-day range.
  if (
    input.endAt === null ||
    (input.endAt === undefined && input.allDay !== undefined)
  ) {
    endAt = startAt + defaultDuration;
  }

  if (input.startAt !== undefined || input.endAt !== undefined || input.allDay !== undefined) {
    validateRange(startAt, endAt);

    if (allDay && (startAt % DAY_MS !== 0 || endAt % DAY_MS !== 0)) {
      throw new CalendarError('All-day events must use UTC midnight dates.');
    }

    assignments.push('start_at = ?', 'end_at = ?', 'all_day = ?');
    values.push(startAt, endAt, allDay ? 1 : 0);
  }

  if (assignments.length === 0) {
    return existing;
  }

  assignments.push('updated_at = ?');
  values.push(Date.now(), eventId, userId);

  await runInTransaction(db, async () => {
    await db.runAsync(
      `UPDATE calendar_events SET ${assignments.join(', ')} WHERE id = ? AND user_id = ?`,
      ...values
    );
  });

  const updated = await getCalendarEvent(db, userId, eventId);

  if (!updated) {
    throw new CalendarError('Event not found.');
  }

  return updated;
}

export async function deleteCalendarEvent(
  db: SQLiteDatabase,
  userId: number,
  eventId: string
): Promise<CalendarEvent> {
  const existing = await getCalendarEvent(db, userId, eventId);

  if (!existing) {
    throw new CalendarError('Event not found.');
  }

  await runInTransaction(db, async () => {
    await db.runAsync(
      'DELETE FROM calendar_events WHERE id = ? AND user_id = ?',
      eventId,
      userId
    );
  });

  return existing;
}

export type SearchCalendarEventsOptions = {
  /** Inclusive lower bound in UTC milliseconds. */
  from?: number;
  /** Exclusive upper bound in UTC milliseconds. */
  to?: number;
  query?: string | null;
  eventId?: string | null;
  limit?: number;
  /** IANA zone used to compare floating all-day dates. Defaults to the device zone. */
  timezone?: string | null;
};

export type CalendarSearchResult = {
  events: CalendarEvent[];
  from: number;
  to: number;
  truncated: boolean;
};

function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

/**
 * Returns events that overlap the requested window. All-day events are
 * compared as floating local dates, so they stay on the correct calendar day
 * when the device timezone changes.
 */
export async function searchCalendarEvents(
  db: SQLiteDatabase,
  userId: number,
  options: SearchCalendarEventsOptions = {}
): Promise<CalendarSearchResult> {
  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? CALENDAR_SEARCH_LIMIT), 1),
    CALENDAR_SEARCH_LIMIT
  );
  const now = Date.now();
  const timezone = resolveTimeZone(options.timezone);

  if (options.eventId?.trim()) {
    const event = await getCalendarEvent(db, userId, options.eventId.trim());

    return {
      events: event ? [event] : [],
      from: options.from ?? now,
      to: options.to ?? now,
      truncated: false,
    };
  }

  const from = Math.trunc(options.from ?? now);
  let to = Math.trunc(options.to ?? from + 7 * DAY_MS);

  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    throw new CalendarError('The search window must have a start before its end.');
  }

  to = Math.min(to, from + 366 * DAY_MS);

  const query = options.query?.trim() ?? '';
  const params: (string | number)[] = [userId, to + DAY_MS, from - DAY_MS];

  let sql = `SELECT ${EVENT_COLUMNS}
    FROM calendar_events
    WHERE user_id = ?
      AND start_at < ?
      AND (end_at > ? OR rrule IS NOT NULL)`;

  if (query) {
    const pattern = likePattern(query);
    sql +=
      " AND (title LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\' OR location LIKE ? ESCAPE '\\')";
    params.push(pattern, pattern, pattern);
  }

  sql += ' ORDER BY start_at ASC, title COLLATE NOCASE ASC LIMIT 500';

  const rows = await db.getAllAsync<CalendarEventRow>(sql, ...params);
  const fromKey = timeZoneDateKey(from, timezone);
  const toKey = timeZoneDateKey(to, timezone);
  const candidates: CalendarEvent[] = [];
  const maxCandidates = 500;
  let truncated = false;

  const overlapsWindow = (event: CalendarEvent): boolean => {
    if (event.allDay) {
      const eventStartKey = utcStartToDateKey(event.startAt);
      const eventEndKey = utcStartToDateKey(event.endAt);
      return eventStartKey < toKey && eventEndKey > fromKey;
    }

    return event.startAt < to && event.endAt > from;
  };

  for (const row of rows) {
    const event = toCalendarEvent(row);

    if (event.rrule) {
      let expansion: CalendarOccurrenceExpansion;

      try {
        expansion = expandCalendarOccurrences(event, {
          from,
          to,
          max: CALENDAR_MAX_OCCURRENCES,
        });
      } catch {
        // Skip one malformed legacy series instead of failing the whole search.
        if (overlapsWindow(event)) {
          candidates.push(event);
        }
        continue;
      }

      if (expansion.truncated) {
        truncated = true;
      }

      for (const occurrence of expansion.occurrences) {
        const occurrenceEvent = {
          ...event,
          startAt: occurrence.startAt,
          endAt: occurrence.endAt,
        };

        if (!overlapsWindow(occurrenceEvent)) {
          continue;
        }

        candidates.push(occurrenceEvent);

        if (candidates.length >= maxCandidates) {
          truncated = true;
          break;
        }
      }
    } else if (overlapsWindow(event)) {
      candidates.push(event);
    }

    if (candidates.length >= maxCandidates) {
      truncated = true;
      break;
    }
  }

  candidates.sort(
    (a, b) => a.startAt - b.startAt || a.title.localeCompare(b.title)
  );

  return {
    events: candidates.slice(0, limit),
    from,
    to,
    truncated: truncated || candidates.length > limit,
  };
}

/** Events with a reminder set or a stale scheduled notification. */
export async function listCalendarEventsWithReminders(
  db: SQLiteDatabase,
  userId: number
): Promise<CalendarEvent[]> {
  const rows = await db.getAllAsync<CalendarEventRow>(
    `SELECT ${EVENT_COLUMNS}
     FROM calendar_events
     WHERE user_id = ? AND (remind_minutes IS NOT NULL OR notification_id IS NOT NULL)
     ORDER BY start_at ASC`,
    userId
  );

  return rows.map(toCalendarEvent);
}

/** Every event for a user, used by local ICS export. */
export async function listCalendarEventsForExport(
  db: SQLiteDatabase,
  userId: number
): Promise<CalendarEvent[]> {
  const rows = await db.getAllAsync<CalendarEventRow>(
    `SELECT ${EVENT_COLUMNS}
     FROM calendar_events
     WHERE user_id = ?
     ORDER BY start_at ASC, title ASC`,
    userId
  );

  return rows.map(toCalendarEvent);
}

export function eventDurationMs(event: CalendarEvent): number {
  return event.endAt - event.startAt;
}

/** Short human-readable when-label used in tool traces and chat confirmations. */
export function formatCalendarEventWhen(event: Pick<CalendarEvent, 'startAt' | 'endAt' | 'allDay' | 'timezone'>): string {
  if (event.allDay) {
    const startKey = utcStartToDateKey(event.startAt);
    const days = Math.max(1, Math.round((event.endAt - event.startAt) / DAY_MS));

    if (days <= 1) {
      return `${formatCalendarDate(startKey)} (all day)`;
    }

    // The stored end is exclusive; show the last included calendar date.
    const inclusiveEndKey = utcStartToDateKey(event.endAt - DAY_MS);
    return `${formatCalendarDate(startKey)} – ${formatCalendarDate(inclusiveEndKey)} (all day)`;
  }

  const date = new Intl.DateTimeFormat(undefined, {
    timeZone: event.timezone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(event.startAt));
  const time = new Intl.DateTimeFormat(undefined, {
    timeZone: event.timezone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(event.startAt));

  return `${date}, ${time}`;
}

function formatCalendarDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: year === new Date().getFullYear() ? undefined : 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12, 0, 0)));
}

export const CALENDAR_DAY_MS = DAY_MS;
export const CALENDAR_HOUR_MS = HOUR_MS;
