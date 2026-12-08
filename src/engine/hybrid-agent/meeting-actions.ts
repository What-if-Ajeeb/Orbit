import type { SQLiteDatabase } from 'expo-sqlite';

import {
  formatCalendarEventWhen,
  searchCalendarEvents,
  type CalendarEvent,
} from '@/engine/calendar/calendar';
import { parseTaskText } from '@/shared/utils/dates';

import type { HybridCapabilityCall, HybridIntent } from '@/engine/hybrid-agent/types';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const MEETING_NOUN =
  /\b(?:meeting|meetings|event|events|appointment|appointments|calendar)\b/i;
const CREATE_VERB =
  /\b(?:add|create|make|schedule|set\s+up|set\s+karo|set\s+kar\s+do|book|save|fix|rakho|rakh|rakh\s+do|rakhni|rakhna|banao|bana\s+do|lagao|laga\s+do|lagado)\b/i;
const READ_VERB =
  /\b(?:list|show|search|find|what|which|kya|kaunse|batao|dikhao|dikha)\b/i;
const UPDATE_VERB = /\b(?:update|reschedule|change|move|badal|badlo)\b/i;
const DELETE_VERB = /\b(?:delete|remove|cancel|hatao|hata)\b/i;

const BAJE_TIME = /\b\d{1,2}(?:\s*[:.]\s*\d{2})?\s*(?:baje|bje|a\.?m\.?|p\.?m\.?)\b/i;
const COLON_TIME = /\b\d{1,2}[:.]\d{2}\b/;
const PERIOD_WORD =
  /\b(?:subah|morning|dopahar|afternoon|shaam|evening|raat|night|tonight)\b/i;

const EMAIL_ADDRESS = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const URL = /https?:\/\/[^\s,;]+/i;

export type MeetingIntent = {
  title: string;
  /** ISO 8601 start timestamp. */
  start: string;
  /** ISO 8601 end timestamp. */
  end: string;
  location?: string;
  notes?: string;
};

export type MeetingEmailIntent = {
  to: string;
};

export type MeetingEvent = Pick<
  CalendarEvent,
  'id' | 'title' | 'notes' | 'location' | 'startAt' | 'endAt' | 'allDay' | 'timezone'
>;

/** A calendar request needs a clock or a period word, not just a date. */
export function hasMeetingClock(text: string): boolean {
  return BAJE_TIME.test(text) || COLON_TIME.test(text) || PERIOD_WORD.test(text);
}

function stripRequestFraming(text: string): string {
  return text
    .replace(
      /[,;]?\s*(?:add|create|make|schedule|set|set\s+up|book|save|fix)\s*(?:kar\s*do|karo|kar\s*de|do|de)?\s*[?.!]*$/i,
      ''
    )
    .replace(
      /[,;]?\s*(?:kar\s*do|karo|kar\s*de|rakho|rakh\s+do|banao|bana\s+do|lagao|laga\s+do|lagado|set\s+karo|set\s+kar\s+do)\s*[?.!]*$/i,
      ''
    )
    .replace(/\s+(?:hai|he|h|hain)\s*[?.!]*$/i, '')
    .trim();
}

function cleanTitle(raw: string): string {
  let title = raw
    .replace(/\b(?:location|venue|place)\s*[:\-]\s*[^,.;]+/gi, ' ')
    .replace(/\b(?:notes?|agenda)\s*[:\-]\s*[^.;]+/gi, ' ')
    .replace(/\bfor\s+\d{1,3}\s*(?:minutes?|mins?|hours?|hrs?)\b/gi, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b(?:online|on\s+zoom|on\s+google\s+meet|in\s+person)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  title = title.replace(
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:add|create|make|schedule|set\s+up|book|save|fix)\s+(?:a\s+|an\s+|the\s+)?/i,
    ''
  );

  // "kal 5 baje ki meeting" and "calendar me ... meeting" leave grammatical
  // particles in the title. They are not part of the meeting name.
  title = title.replace(/^(?:ki|ka|ke|me|mein|to|ko|for|about|with)\s+/i, '');

  if (/\b(?:meeting|event|appointment)\b/i.test(title)) {
    title = title.replace(/^calendar(?:\s+(?:me|mein|pe|par))?\s*/i, '');
  }

  title = title.replace(/\s+/g, ' ').trim();

  const generic = title.match(/^(meeting|event|appointment|calendar)(?:\s+(.*))?$/i);

  if (generic) {
    const noun = generic[1].toLowerCase() === 'calendar' ? 'Meeting' : capitalize(generic[1]);
    const rest = (generic[2] ?? '').trim();
    return rest ? `${noun} ${rest}` : noun;
  }

  if (!title) {
    return 'Meeting';
  }

  return title.charAt(0).toUpperCase() + title.slice(1);
}

function capitalize(value: string): string {
  return value.length > 0 ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : value;
}

/**
 * A follow-up like "kal 5 baje ... meeting hai" is a meeting request, not a
 * question. Its surrounding words are often filler ("bola to", "kuch"), so use
 * only meaningful words as the title and fall back to "Meeting".
 */
const TITLE_FILLER =
  /\b(?:a|an|the|please|add|create|make|new|schedule|set|up|book|save|fix|karo|kar|do|de|rakho|rakh|banao|bana|lagao|laga|hai|he|h|hain|to|ki|ka|ke|ko|bola|kaha|kuch|bugging|wala|wali|online|location|venue|place|at|on|for|with|and)\b/gi;

function statementTitle(raw: string): string {
  const cleaned = raw
    .replace(TITLE_FILLER, ' ')
    .replace(/\b(?:meeting|event|appointment|calendar)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return 'Meeting';
  }

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function parseDurationMs(text: string): number {
  const match = text.match(/\b(?:for\s+)?(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i);

  if (!match) {
    return HOUR_MS;
  }

  const amount = Math.min(Math.max(Number(match[1]), 5), 12 * 60);
  const unit = match[2].toLowerCase();
  return amount * (unit.startsWith('h') ? HOUR_MS : MINUTE_MS);
}

function extractLocation(text: string): string | null {
  const url = text.match(URL)?.[0]?.replace(/[).]+$/, '');

  if (url) {
    return url;
  }

  const explicit = text.match(/\b(?:location|venue|place)\s*[:\-]\s*([^,.;\n]+)/i);

  if (explicit?.[1]?.trim()) {
    return explicit[1].trim().slice(0, 300);
  }

  if (/\bzoom\b/i.test(text)) return 'Zoom';
  if (/\bgoogle\s+meet\b/i.test(text)) return 'Google Meet';
  if (/\bmicrosoft\s+teams\b|\bteams\b/i.test(text)) return 'Microsoft Teams';
  if (/\b(?:online|video\s+call)\b/i.test(text)) return 'Online';

  return null;
}

function extractNotes(text: string): string | null {
  const explicit = text.match(/\b(?:notes?|agenda)\s*[:\-]\s*([^.;\n]+)/i);

  if (explicit?.[1]?.trim()) {
    return explicit[1].trim().slice(0, 5_000);
  }

  // "title today news notes care on book" is a common quick-add form. Only
  // accept the unpunctuated form when an explicit title marker is present, so
  // prose like "meeting notes with the team" is not turned into notes.
  if (/\b(?:title|subject)\b/i.test(text)) {
    const loose = text.match(/\b(?:notes?|agenda)\b\s*[:\-]?\s*(.+)$/i);
    const value = loose?.[1]?.trim();
    return value ? value.slice(0, 5_000) : null;
  }

  return null;
}

function extractTitle(text: string): string | null {
  const match = text.match(/\b(?:title|subject)\b\s*[:\-]?\s*(.+)$/i);

  if (!match?.[1]) {
    return null;
  }

  const stop = match[1].search(/\b(?:notes?|agenda)\b\s*[:\-]?/i);
  const value = (stop >= 0 ? match[1].slice(0, stop) : match[1]).trim().replace(/[.;,]+$/, '');
  return value || null;
}

/**
 * Recognises a clear meeting-creation request and turns it into the exact
 * payload used by the calendar approval card. Ambiguous text is left to the
 * model, and read/update/delete requests never become a create card.
 */
export function parseMeetingIntent(text: string, now: number = Date.now()): MeetingIntent | null {
  const value = text.trim();
  const labeledTitle = extractTitle(value);
  const hasEventShorthand =
    Boolean(labeledTitle) && (BAJE_TIME.test(value) || COLON_TIME.test(value));

  if (!value || (!MEETING_NOUN.test(value) && !hasEventShorthand) || !hasMeetingClock(value)) {
    return null;
  }

  if (READ_VERB.test(value) || UPDATE_VERB.test(value) || DELETE_VERB.test(value)) {
    return null;
  }

  const startsWithMeeting = /^(?:please\s+)?(?:a\s+|an\s+|the\s+)?(?:meeting|event|appointment)\b/i.test(
    value
  );
  const endsWithMeeting =
    /\b(?:meeting|event|appointment)\s*(?:hai|he|h|hain)?\s*[?.!]*$/i.test(value);
  const statementOnly =
    /\b(?:meeting|event|appointment)\s*(?:hai|he|h|hain)\s*[?.!]*$/i.test(value) &&
    !CREATE_VERB.test(value);

  if (!CREATE_VERB.test(value) && !startsWithMeeting && !endsWithMeeting && !hasEventShorthand) {
    return null;
  }

  const parsed = parseTaskText(stripRequestFraming(value), now);

  if (!parsed.hasTime || parsed.dueAt === null) {
    return null;
  }

  const title = labeledTitle
    ? labeledTitle.charAt(0).toUpperCase() + labeledTitle.slice(1)
    : statementOnly
      ? statementTitle(parsed.title)
      : cleanTitle(parsed.title);
  const location = extractLocation(value);
  const notes = extractNotes(value);

  return {
    title,
    start: new Date(parsed.dueAt).toISOString(),
    end: new Date(parsed.dueAt + parseDurationMs(value)).toISOString(),
    ...(location ? { location } : {}),
    ...(notes ? { notes } : {}),
  };
}

/** Recognises "email the meeting invite to someone@example.com". */
export function parseMeetingEmailIntent(text: string): MeetingEmailIntent | null {
  if (!/\b(?:email|e-mail|mail|invite|invitation)\b/i.test(text)) {
    return null;
  }
  if (!/\b(?:meeting|event|calendar|invite|invitation)\b/i.test(text)) {
    return null;
  }

  const match = text.match(EMAIL_ADDRESS);
  return match ? { to: match[0].toLowerCase() } : null;
}

export function meetingProposalIntent(
  text: string,
  now: number = Date.now()
): HybridIntent | null {
  const meeting = parseMeetingIntent(text, now);

  if (!meeting) {
    return null;
  }

  return {
    kind: 'calendar.create',
    confidence: 0.96,
    calls: [meetingProposalCall(meeting)],
    notes: ['Matched a deterministic meeting proposal.'],
    decision: 'SAFE_AUTO',
  };
}

export function meetingEmailProposalIntent(
  email: MeetingEmailIntent,
  event: MeetingEvent | null
): HybridIntent | null {
  if (!event) {
    return null;
  }

  return {
    kind: 'email.send',
    confidence: 0.94,
    calls: [meetingEmailProposalCall(event, email.to)],
    notes: ['Matched a deterministic meeting-invite email proposal.'],
    decision: 'SAFE_AUTO',
  };
}

export function meetingProposalCall(intent: MeetingIntent): HybridCapabilityCall {
  return {
    toolName: 'agent_action_propose',
    args: {
      kind: 'calendar',
      payload: { ...intent },
    },
  };
}

export function meetingEmailProposalCall(
  event: MeetingEvent,
  recipient: string
): HybridCapabilityCall {
  const email = buildMeetingEmail(event, recipient);

  return {
    toolName: 'agent_action_propose',
    args: {
      kind: 'email',
      payload: email,
    },
  };
}

export function buildMeetingEmail(
  event: MeetingEvent,
  to: string
): { to: string; subject: string; body: string } {
  const lines = [
    'Hi,',
    '',
    "You're invited to a meeting.",
    '',
    `Meeting: ${event.title}`,
    `When: ${formatCalendarEventWhen(event)}`,
    ...(event.location ? [`Location: ${event.location}`] : []),
    ...(event.notes ? [`Notes: ${event.notes}`] : []),
    `Meeting ID: ${event.id}`,
    '',
    '— Orbit',
  ];

  return {
    to,
    subject: `Meeting invite: ${event.title}`,
    body: lines.join('\n'),
  };
}

/**
 * Finds the most recently created calendar event so an email request can reuse
 * the meeting details that were just confirmed.
 */
export async function findLatestMeetingEvent(
  db: SQLiteDatabase,
  userId: number,
  now: number = Date.now()
): Promise<CalendarEvent | null> {
  const result = await searchCalendarEvents(db, userId, {
    from: now - 7 * DAY_MS,
    to: now + 366 * DAY_MS,
    limit: 50,
  });

  const recent = result.events.filter((event) => now - event.createdAt < DAY_MS);
  const pool = recent.length > 0 ? recent : result.events;

  return [...pool].sort((left, right) => right.createdAt - left.createdAt)[0] ?? null;
}
