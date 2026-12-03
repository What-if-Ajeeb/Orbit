import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from './db-transaction';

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

export async function createCalendarEvent(
  db: SQLiteDatabase,
  userId: number,
  input: CreateCalendarEventInput
): Promise<CalendarEvent> {
  const title = normalizeTitle(input.title);
  const allDay = input.allDay === true;
  const timezone = resolveTimeZone(input.timezone);
  const startAt = Math.trunc(input.startAt);
  const endAt = Math.trunc(input.endAt ?? startAt + (allDay ? DAY_MS : HOUR_MS));

  validateRange(startAt, endAt);

  if (allDay && (startAt % DAY_MS !== 0 || endAt % DAY_MS !== 0)) {
    throw new CalendarError('All-day events must use UTC midnight dates.');
  }

  const notes = normalizeOptionalText(input.notes, CALENDAR_NOTES_MAX, 'Notes');
  const location = normalizeOptionalText(
    input.location,
    CALENDAR_LOCATION_MAX,
    'Location'
  );
  const remindMinutes = normalizeRemindMinutes(input.remindMinutes);
  const rrule = normalizeOptionalText(input.rrule, 1_000, 'Recurrence rule');
  const externalUid = normalizeOptionalText(input.externalUid, 500, 'External UID');
  const source = normalizeSource(input.source);
  const id = createCalendarEventId();
  const now = Date.now();

  await runInTransaction(db, async () => {
    await db.runAsync(
      `INSERT INTO calendar_events
         (id, user_id, title, notes, location, start_at, end_at, all_day,
          timezone, remind_minutes, notification_id, rrule, source,
          external_uid, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
      id,
      userId,
      title,
      notes,
      location,
      startAt,
      endAt,
      allDay ? 1 : 0,
      timezone,
      remindMinutes,
      rrule,
      source,
      externalUid,
      now,
      now
    );
  });

  const created = await getCalendarEvent(db, userId, id);

  if (!created) {
    throw new CalendarError('Could not save the event.');
  }

  return created;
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
    values.push(normalizeOptionalText(input.rrule, 1_000, 'Recurrence rule'));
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
      AND end_at > ?`;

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
  const events: CalendarEvent[] = [];

  for (const row of rows) {
    const event = toCalendarEvent(row);

    if (event.allDay) {
      const eventStartKey = utcStartToDateKey(event.startAt);
      const eventEndKey = utcStartToDateKey(event.endAt);

      if (eventStartKey >= toKey || eventEndKey <= fromKey) {
        continue;
      }
    } else if (event.startAt >= to || event.endAt <= from) {
      continue;
    }

    events.push(event);

    if (events.length >= limit) {
      break;
    }
  }

  return {
    events,
    from,
    to,
    truncated: events.length >= limit && rows.length > events.length,
  };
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
