import type { SQLiteDatabase } from 'expo-sqlite';

import {
  CALENDAR_DAY_MS,
  CALENDAR_LOCATION_MAX,
  CALENDAR_MAX_DURATION_MS,
  CALENDAR_NOTES_MAX,
  CALENDAR_TITLE_MAX,
  CalendarError,
  createCalendarEvents,
  dateKeyToUtcStart,
  getDeviceTimeZone,
  isValidTimeZone,
  listCalendarEventsForExport,
  normalizeDateKey,
  normalizeRecurrenceRule,
  timeZoneDateKey,
  utcStartToDateKey,
  zonedDateTimeParts,
  zonedDateTimeToUtcMs,
  type CalendarEvent,
  type CreateCalendarEventInput,
} from './calendar';

const MINUTE_MS = 60 * 1000;

export const CALENDAR_ICS_MAX_CHARS = 5 * 1024 * 1024;
export const CALENDAR_ICS_MAX_EVENTS = 2_000;

export class CalendarIcsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CalendarIcsError';
  }
}

type IcsProperty = {
  name: string;
  params: Record<string, string>;
  value: string;
};

type ParsedDate = {
  allDay: boolean;
  timestamp: number;
  timezone: string;
};

type EventParseResult =
  | {
      kind: 'event';
      input: CreateCalendarEventInput;
      warnings: string[];
    }
  | { kind: 'skip'; reason: string }
  | { kind: 'invalid'; reason: string };

function splitUnquoted(value: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;

  for (const char of value) {
    if (char === '"') {
      quoted = !quoted;
      current += char;
    } else if (char === separator && !quoted) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }

  parts.push(current);
  return parts;
}

function decodeParameterValue(value: string): string {
  return value
    .replace(/\^n/gi, '\n')
    .replace(/\^'/g, '"')
    .replace(/\^\^/g, '^');
}

function parseIcsProperty(line: string): IcsProperty | null {
  let colon = -1;
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];

    if (char === '"') {
      quoted = !quoted;
    } else if (char === ':' && !quoted) {
      colon = index;
      break;
    }
  }

  if (colon <= 0) {
    return null;
  }

  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const segments = splitUnquoted(head, ';');
  const name = segments.shift()?.trim().toUpperCase();

  if (!name || !/^[A-Z0-9-]+$/.test(name)) {
    return null;
  }

  const params: Record<string, string> = {};

  for (const segment of segments) {
    const equals = segment.indexOf('=');

    if (equals <= 0) {
      continue;
    }

    const key = segment.slice(0, equals).trim().toUpperCase();
    let paramValue = segment.slice(equals + 1).trim();

    if (
      paramValue.length >= 2 &&
      paramValue.startsWith('"') &&
      paramValue.endsWith('"')
    ) {
      paramValue = paramValue.slice(1, -1);
    }

    params[key] = decodeParameterValue(paramValue);
  }

  return { name, params, value };
}

function unfoldIcsLines(text: string): string[] {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines: string[] = [];

  for (const raw of normalized.split('\n')) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && lines.length > 0) {
      lines[lines.length - 1] += raw.slice(1);
    } else {
      lines.push(raw);
    }
  }

  return lines;
}

function* iterateVEvents(lines: string[]): Generator<IcsProperty[]> {
  let current: IcsProperty[] | null = null;
  let depth = 0;

  for (const line of lines) {
    const property = parseIcsProperty(line);

    if (!property) {
      continue;
    }

    if (property.name === 'BEGIN' && property.value.toUpperCase() === 'VEVENT') {
      current = [];
      depth = 1;
      continue;
    }

    if (!current) {
      continue;
    }

    if (property.name === 'BEGIN') {
      depth += 1;
    } else if (property.name === 'END') {
      depth -= 1;
    }

    current.push(property);

    if (depth === 0) {
      yield current;
      current = null;
    }
  }
}

function firstProperty(
  properties: IcsProperty[],
  name: string
): IcsProperty | null {
  return properties.find((property) => property.name === name) ?? null;
}

/** Drops nested components such as VALARM so their fields cannot shadow VEVENT. */
function topLevelProperties(properties: IcsProperty[]): IcsProperty[] {
  const top: IcsProperty[] = [];
  let depth = 0;

  for (const property of properties) {
    if (property.name === 'BEGIN') {
      depth += 1;
      continue;
    }

    if (property.name === 'END') {
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (depth === 0) {
      top.push(property);
    }
  }

  return top;
}

/** RFC 5545 text escaping for SUMMARY, DESCRIPTION and LOCATION. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

export function unescapeIcsText(value: string): string {
  let output = '';

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];

    if (char !== '\\') {
      output += char;
      continue;
    }

    const next = value[index + 1];

    if (next === 'n' || next === 'N') {
      output += '\n';
      index += 1;
    } else if (next === ',' || next === ';' || next === '\\') {
      output += next;
      index += 1;
    } else {
      output += char;
    }
  }

  return output;
}

function utf8ByteLength(char: string): number {
  const code = char.codePointAt(0) ?? 0;

  if (code <= 0x7f) return 1;
  if (code <= 0x7ff) return 2;
  if (code <= 0xffff) return 3;
  return 4;
}

/** Folds a content line at 75 UTF-8 octets, as required by RFC 5545. */
export function foldIcsLine(line: string): string {
  const output: string[] = [];
  let current = '';
  let bytes = 0;

  for (const char of Array.from(line)) {
    const charBytes = utf8ByteLength(char);

    if (bytes + charBytes > 75 && current) {
      output.push(current);
      current = ` ${char}`;
      bytes = 1 + charBytes;
    } else {
      current += char;
      bytes += charBytes;
    }
  }

  if (current) {
    output.push(current);
  }

  return output.join('\r\n');
}

function formatIcsUtc(timestamp: number): string {
  return new Date(timestamp)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

function formatIcsDate(dateKey: string): string {
  return dateKey.replace(/-/g, '');
}

function formatIcsZoned(
  timestamp: number,
  timeZone: string
): string {
  const parts = zonedDateTimeParts(timestamp, timeZone);

  return `${String(parts.year).padStart(4, '0')}${String(parts.month).padStart(
    2,
    '0'
  )}${String(parts.day).padStart(2, '0')}T${String(parts.hour).padStart(
    2,
    '0'
  )}${String(parts.minute).padStart(2, '0')}${String(parts.second).padStart(
    2,
    '0'
  )}`;
}

const WINDOWS_TIME_ZONES: Record<string, string> = {
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'Central Standard Time': 'America/Chicago',
  'Eastern Standard Time': 'America/New_York',
  'GMT Standard Time': 'Europe/London',
  'India Standard Time': 'Asia/Kolkata',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'Romance Standard Time': 'Europe/Paris',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'W. Europe Standard Time': 'Europe/Berlin',
};

function resolveIcsTimeZone(
  timeZone: string | null | undefined,
  fallback: string
): string {
  const raw = (timeZone ?? '').trim().replace(/^\/+/, '');

  if (!raw) {
    return fallback;
  }

  const mapped = WINDOWS_TIME_ZONES[raw] ?? raw;
  return isValidTimeZone(mapped) ? mapped : fallback;
}

function parseIcsDate(
  value: string,
  params: Record<string, string>,
  fallbackTimeZone: string
): ParsedDate | null {
  const text = value.trim();

  if (!text) {
    return null;
  }

  if (params.VALUE?.toUpperCase() === 'DATE' || /^\d{8}$/.test(text)) {
    const compact = text.replace(/-/g, '');

    if (!/^\d{8}$/.test(compact)) {
      return null;
    }

    const dateKey = normalizeDateKey(
      `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`
    );

    if (!dateKey) {
      return null;
    }

    return {
      allDay: true,
      timestamp: dateKeyToUtcStart(dateKey),
      timezone: resolveIcsTimeZone(params.TZID, fallbackTimeZone),
    };
  }

  const compact = text.replace(/[-:]/g, '').replace(/\.\d+/, '');
  const match =
    /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(compact);

  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const utc = Boolean(match[7]);
  const timezone = utc
    ? 'UTC'
    : resolveIcsTimeZone(params.TZID, fallbackTimeZone);
  const timestamp = utc
    ? Date.UTC(year, month - 1, day, hour, minute, second)
    : zonedDateTimeToUtcMs(
        year,
        month,
        day,
        hour,
        minute,
        second,
        timezone
      );

  if (!Number.isFinite(timestamp)) {
    return null;
  }

  if (
    utc &&
    (new Date(timestamp).getUTCFullYear() !== year ||
      new Date(timestamp).getUTCMonth() !== month - 1 ||
      new Date(timestamp).getUTCDate() !== day ||
      new Date(timestamp).getUTCHours() !== hour ||
      new Date(timestamp).getUTCMinutes() !== minute ||
      new Date(timestamp).getUTCSeconds() !== second)
  ) {
    return null;
  }

  return { allDay: false, timestamp, timezone };
}

function parseIcsDuration(value: string): number | null {
  const match =
    /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
      value.trim()
    );

  if (!match) {
    return null;
  }

  const sign = match[1] === '-' ? -1 : 1;
  const weeks = Number(match[2] ?? 0);
  const days = Number(match[3] ?? 0);
  const hours = Number(match[4] ?? 0);
  const minutes = Number(match[5] ?? 0);
  const seconds = Number(match[6] ?? 0);
  const duration =
    weeks * 7 * CALENDAR_DAY_MS +
    days * CALENDAR_DAY_MS +
    hours * 60 * MINUTE_MS +
    minutes * MINUTE_MS +
    seconds * 1000;

  return sign * duration;
}

type AlarmTrigger = {
  offsetMs: number;
  relatedToEnd: boolean;
};

function parseAlarmTrigger(properties: IcsProperty[]): AlarmTrigger | null {
  let inAlarm = false;
  let trigger: IcsProperty | null = null;
  let relatedToEnd = false;

  for (const property of properties) {
    if (property.name === 'BEGIN' && property.value.toUpperCase() === 'VALARM') {
      inAlarm = true;
      trigger = null;
      relatedToEnd = false;
      continue;
    }

    if (property.name === 'END' && property.value.toUpperCase() === 'VALARM') {
      if (inAlarm && trigger) {
        const value = trigger.value.trim();

        if (trigger.params.VALUE?.toUpperCase() === 'DATE-TIME') {
          inAlarm = false;
          continue;
        }

        const duration = parseIcsDuration(value);

        if (duration !== null && duration <= 0) {
          return {
            offsetMs: Math.abs(duration),
            relatedToEnd:
              relatedToEnd ||
              trigger.params.RELATED?.toUpperCase() === 'END',
          };
        }
      }

      inAlarm = false;
      continue;
    }

    if (!inAlarm) {
      continue;
    }

    if (property.name === 'TRIGGER') {
      trigger = property;
      relatedToEnd = property.params.RELATED?.toUpperCase() === 'END';
    }
  }

  return null;
}

function reminderMinutesFor(
  properties: IcsProperty[],
  durationMs: number
): number | null {
  const trigger = parseAlarmTrigger(properties);

  if (!trigger) {
    return null;
  }

  const offset = trigger.relatedToEnd
    ? durationMs - trigger.offsetMs
    : trigger.offsetMs;
  const minutes = Math.round(offset / MINUTE_MS);

  if (!Number.isFinite(minutes) || minutes < 0) {
    return null;
  }

  return Math.min(minutes, 60 * 24 * 30);
}

function stableFallbackUid(
  title: string,
  startAt: number,
  endAt: number
): string {
  let hash = 0x811c9dc5;
  const input = `${title}|${startAt}|${endAt}`;

  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return `ics-${(hash >>> 0).toString(36)}`;
}

function clampText(
  value: string | null,
  max: number,
  fallback = ''
): string | null {
  const text = value?.trim() ?? '';

  if (!text) {
    return fallback || null;
  }

  return text.slice(0, max);
}

function parseEvent(
  properties: IcsProperty[],
  fallbackTimeZone: string
): EventParseResult {
  const top = topLevelProperties(properties);
  const status = firstProperty(top, 'STATUS')?.value.trim().toUpperCase();

  if (status === 'CANCELLED') {
    return { kind: 'skip', reason: 'Cancelled event' };
  }

  if (firstProperty(top, 'RECURRENCE-ID')) {
    return { kind: 'skip', reason: 'Recurring exception' };
  }

  const startProperty = firstProperty(top, 'DTSTART');

  if (!startProperty) {
    return { kind: 'invalid', reason: 'Missing DTSTART' };
  }

  const start = parseIcsDate(
    startProperty.value,
    startProperty.params,
    fallbackTimeZone
  );

  if (!start) {
    return { kind: 'invalid', reason: 'Invalid DTSTART' };
  }

  const endProperty = firstProperty(top, 'DTEND');
  const durationProperty = firstProperty(top, 'DURATION');
  let endAt: number;

  if (endProperty) {
    const end = parseIcsDate(
      endProperty.value,
      endProperty.params,
      start.timezone
    );

    if (!end) {
      return { kind: 'invalid', reason: 'Invalid DTEND' };
    }

    endAt = start.allDay
      ? end.allDay
        ? end.timestamp
        : dateKeyToUtcStart(timeZoneDateKey(end.timestamp, start.timezone))
      : end.timestamp;
  } else if (durationProperty) {
    const duration = parseIcsDuration(durationProperty.value);

    if (duration === null || duration < 0) {
      return { kind: 'invalid', reason: 'Invalid DURATION' };
    }

    endAt = start.timestamp + duration;
  } else {
    endAt =
      start.timestamp + (start.allDay ? CALENDAR_DAY_MS : 60 * MINUTE_MS);
  }

  if (start.allDay) {
    endAt = Math.max(endAt, start.timestamp + CALENDAR_DAY_MS);

    if (endAt - start.timestamp > CALENDAR_MAX_DURATION_MS) {
      return { kind: 'invalid', reason: 'Event is longer than 366 days' };
    }
  } else if (endAt <= start.timestamp) {
    endAt = start.timestamp + 60 * MINUTE_MS;
  } else if (endAt - start.timestamp > CALENDAR_MAX_DURATION_MS) {
    return { kind: 'invalid', reason: 'Event is longer than 366 days' };
  }

  const summaryProperty = firstProperty(top, 'SUMMARY');
  const summary = unescapeIcsText(summaryProperty?.value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const title = (summary || 'Imported event').slice(0, CALENDAR_TITLE_MAX);
  const descriptionProperty = firstProperty(top, 'DESCRIPTION');
  const locationProperty = firstProperty(top, 'LOCATION');
  const notes = clampText(
    descriptionProperty ? unescapeIcsText(descriptionProperty.value) : null,
    CALENDAR_NOTES_MAX
  );
  const location = clampText(
    locationProperty ? unescapeIcsText(locationProperty.value) : null,
    CALENDAR_LOCATION_MAX
  );
  const warnings: string[] = [];
  let rrule: string | null = null;
  const ruleProperty = firstProperty(top, 'RRULE');

  if (ruleProperty) {
    try {
      rrule = normalizeRecurrenceRule(ruleProperty.value);
    } catch {
      warnings.push(`Unsupported repeat rule for “${title}”; imported once.`);
    }
  }

  const uidProperty = firstProperty(top, 'UID');
  const uid = clampText(
    uidProperty ? unescapeIcsText(uidProperty.value) : null,
    500,
    stableFallbackUid(title, start.timestamp, endAt)
  );

  return {
    kind: 'event',
    input: {
      title,
      notes,
      location,
      startAt: start.timestamp,
      endAt,
      allDay: start.allDay,
      timezone: start.timezone,
      remindMinutes: reminderMinutesFor(
        properties,
        Math.max(0, endAt - start.timestamp)
      ),
      rrule,
      source: 'ics',
      externalUid: uid,
    },
    warnings,
  };
}

export type CalendarIcsImportResult = {
  imported: number;
  skipped: number;
  invalid: number;
  events: CalendarEvent[];
  warnings: string[];
};

/**
 * Imports all VEVENT blocks from an ICS payload in one transaction. Duplicate
 * external UIDs are skipped, malformed events are counted instead of failing
 * the whole file, and unsupported recurrence rules fall back to a single event.
 */
export async function importCalendarIcs(
  db: SQLiteDatabase,
  userId: number,
  text: string
): Promise<CalendarIcsImportResult> {
  if (typeof text !== 'string' || !text.trim()) {
    throw new CalendarIcsError('The calendar file is empty.');
  }

  if (text.length > CALENDAR_ICS_MAX_CHARS) {
    throw new CalendarIcsError('The calendar file is too large to import.');
  }

  const fallbackTimeZone = getDeviceTimeZone();
  const properties = unfoldIcsLines(text);
  const events: CreateCalendarEventInput[] = [];
  const warnings: string[] = [];
  const seenUids = new Set<string>();
  let skipped = 0;
  let invalid = 0;
  let total = 0;

  const addWarning = (message: string) => {
    if (warnings.length < 5) {
      warnings.push(message);
    }
  };

  for (const eventProperties of iterateVEvents(properties)) {
    total += 1;

    if (total > CALENDAR_ICS_MAX_EVENTS) {
      addWarning(
        `Only the first ${CALENDAR_ICS_MAX_EVENTS} events were imported.`
      );
      break;
    }

    const parsed = parseEvent(eventProperties, fallbackTimeZone);

    if (parsed.kind === 'skip') {
      skipped += 1;
      continue;
    }

    if (parsed.kind === 'invalid') {
      invalid += 1;
      addWarning(parsed.reason);
      continue;
    }

    const uid = parsed.input.externalUid;

    if (uid && seenUids.has(uid)) {
      skipped += 1;
      continue;
    }

    if (uid) {
      seenUids.add(uid);
    }

    for (const warning of parsed.warnings) {
      addWarning(warning);
    }

    events.push(parsed.input);
  }

  if (events.length === 0) {
    return { imported: 0, skipped, invalid, events: [], warnings };
  }

  let result: Awaited<ReturnType<typeof createCalendarEvents>>;

  try {
    result = await createCalendarEvents(db, userId, events);
  } catch (error) {
    throw new CalendarIcsError(
      error instanceof CalendarError
        ? error.message
        : 'Could not import the calendar file.'
    );
  }

  return {
    imported: result.created.length,
    skipped: skipped + result.skipped,
    invalid,
    events: result.created,
    warnings,
  };
}

export type CalendarIcsExportOptions = {
  calendarName?: string;
  now?: number;
};

/** Builds an RFC 5545 calendar from Orbit events. Pure and easy to test. */
export function buildCalendarIcs(
  events: CalendarEvent[],
  options: CalendarIcsExportOptions = {}
): string {
  const now = options.now ?? Date.now();
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Orbit//Orbit Calendar//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeIcsText(options.calendarName ?? 'Orbit Calendar')}`,
  ];

  for (const event of events) {
    const uid = (event.externalUid?.trim() || `${event.id}@orbit.local`)
      .replace(/\s+/g, '-')
      .slice(0, 500);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(uid)}`);
    lines.push(`DTSTAMP:${formatIcsUtc(now)}`);
    lines.push(`CREATED:${formatIcsUtc(event.createdAt)}`);
    lines.push(`LAST-MODIFIED:${formatIcsUtc(event.updatedAt)}`);
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`);

    if (event.notes) {
      lines.push(`DESCRIPTION:${escapeIcsText(event.notes)}`);
    }

    if (event.location) {
      lines.push(`LOCATION:${escapeIcsText(event.location)}`);
    }

    if (event.allDay) {
      lines.push(
        `DTSTART;VALUE=DATE:${formatIcsDate(utcStartToDateKey(event.startAt))}`
      );
      lines.push(
        `DTEND;VALUE=DATE:${formatIcsDate(utcStartToDateKey(event.endAt))}`
      );
    } else if (
      isValidTimeZone(event.timezone) &&
      event.timezone !== 'UTC'
    ) {
      lines.push(
        `DTSTART;TZID=${event.timezone}:${formatIcsZoned(
          event.startAt,
          event.timezone
        )}`
      );
      lines.push(
        `DTEND;TZID=${event.timezone}:${formatIcsZoned(
          event.endAt,
          event.timezone
        )}`
      );
    } else {
      // RFC 5545 wants the Z suffix instead of TZID=UTC, which requires a
      // matching VTIMEZONE block in strict clients.
      lines.push(`DTSTART:${formatIcsUtc(event.startAt)}`);
      lines.push(`DTEND:${formatIcsUtc(event.endAt)}`);
    }

    if (event.rrule) {
      try {
        lines.push(`RRULE:${normalizeRecurrenceRule(event.rrule)}`);
      } catch {
        // A malformed legacy rule is exported as a single event.
      }
    }

    if (event.remindMinutes !== null) {
      lines.push('BEGIN:VALARM');
      lines.push('ACTION:DISPLAY');
      lines.push(`DESCRIPTION:${escapeIcsText(event.title)}`);
      lines.push(`TRIGGER:-PT${event.remindMinutes}M`);
      lines.push('END:VALARM');
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export type PreparedCalendarIcsFile = {
  uri: string;
  fileName: string;
  mimeType: 'text/calendar';
  eventCount: number;
};

function calendarIcsFileName(now: number): string {
  const dateKey = new Date(now).toISOString().slice(0, 10);
  return `orbit-calendar-${dateKey}.ics`;
}

/**
 * Writes the user's calendar into the app cache so the chat layer can hand it
 * to the system share sheet. Native modules are loaded lazily.
 */
export async function prepareCalendarIcsExport(
  db: SQLiteDatabase,
  userId: number,
  options: CalendarIcsExportOptions = {}
): Promise<PreparedCalendarIcsFile | null> {
  const events = await listCalendarEventsForExport(db, userId);

  if (events.length === 0) {
    return null;
  }

  const content = buildCalendarIcs(events, options);
  const { Directory, File, Paths } = await import('expo-file-system');
  const directory = new Directory(Paths.cache, 'calendar-exports');

  if (!directory.exists) {
    directory.create();
  }

  const fileName = calendarIcsFileName(options.now ?? Date.now());
  const file = new File(directory, fileName);

  if (file.exists) {
    file.delete();
  }

  file.create();
  await file.write(content);

  return {
    uri: file.uri,
    fileName,
    mimeType: 'text/calendar',
    eventCount: events.length,
  };
}
