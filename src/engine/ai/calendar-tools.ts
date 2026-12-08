import {
  cancelCalendarEventReminder,
  syncCalendarEventReminder,
} from '@/engine/calendar/calendar-reminders';
import {
  CalendarError,
  addDaysToDateKey,
  CALENDAR_HOUR_MS,
  createCalendarEvent,
  dateKeyToUtcStart,
  deleteCalendarEvent,
  formatCalendarEventWhen,
  getCalendarEvent,
  normalizeDateKey,
  parseCalendarInstant,
  resolveTimeZone,
  searchCalendarEvents,
  timeZoneDateKey,
  updateCalendarEvent,
  type CalendarEvent,
} from '@/engine/calendar/calendar';
import { toolFail, toolOk, type AgentTool } from '@/engine/ai/tool-registry';

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value);
  }

  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
    return Number(value.trim());
  }

  return null;
}

function isDateOnly(value: string): boolean {
  return normalizeDateKey(value) !== null;
}

function serializeEvent(event: CalendarEvent) {
  return {
    id: event.id,
    title: event.title,
    notes: event.notes,
    location: event.location,
    start_at: new Date(event.startAt).toISOString(),
    end_at: new Date(event.endAt).toISOString(),
    start_date: event.allDay ? isoDateKey(event.startAt) : null,
    end_date: event.allDay ? isoDateKey(event.endAt) : null,
    all_day: event.allDay,
    timezone: event.timezone,
    remind_minutes: event.remindMinutes,
    reminder_scheduled: event.remindMinutes !== null && event.notificationId !== null,
    rrule: event.rrule,
    source: event.source,
    when_label: formatCalendarEventWhen(event),
  };
}

function isoDateKey(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function failure(message: string) {
  return { content: toolFail(message), trace: '' };
}

async function syncReminderSafely(
  db: Parameters<typeof syncCalendarEventReminder>[0],
  userId: number,
  event: CalendarEvent,
  requestPermission: boolean
): Promise<CalendarEvent> {
  try {
    return await syncCalendarEventReminder(db, userId, event, { requestPermission });
  } catch (error) {
    console.warn('Could not sync the calendar reminder.', error);
    return event;
  }
}

function parseSearchBound(value: unknown, timezone: string): number | null | undefined {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  return parseCalendarInstant(value, timezone);
}

const searchCalendarTool: AgentTool = {
  definition: {
    name: 'calendar_search',
    description:
      'Search the user’s local Orbit Calendar. Use from/to ISO timestamps to list events in a window, title to match title/notes/location, or eventId for one event. Recurring series return one entry per occurrence in the window. Returns at most 50 events.',
    parameters: {
      type: 'object',
      properties: {
        from: {
          type: 'string',
          description: 'Window start as ISO 8601. Defaults to now.',
        },
        to: {
          type: 'string',
          description: 'Window end as ISO 8601. Defaults to 7 days after from.',
        },
        title: {
          type: 'string',
          description: 'Optional text to match against title, notes or location.',
        },
        query: {
          type: 'string',
          description: 'Legacy alias for title.',
        },
        eventId: {
          type: 'string',
          description: 'Return this exact event instead of searching a window.',
        },
        timezone: {
          type: 'string',
          description:
            'IANA timezone used for bare from/to timestamps. Defaults to the device timezone.',
        },
        limit: {
          type: 'integer',
          description: 'Maximum events to return (1-50).',
        },
      },
      additionalProperties: false,
    },
  },
  meta: { source: 'builtin', permissions: ['calendar.read'] },
  async execute({ db, userId }, args) {
    try {
      const timezone = resolveTimeZone(asString(args.timezone) || null);
      const from = parseSearchBound(args.from, timezone);
      const to = parseSearchBound(args.to, timezone);

      if (from === null && args.from !== undefined) {
        return failure('from must be a valid ISO 8601 timestamp.');
      }

      if (to === null && args.to !== undefined) {
        return failure('to must be a valid ISO 8601 timestamp.');
      }

      const result = await searchCalendarEvents(db, userId, {
        from: from ?? undefined,
        to: to ?? undefined,
        query: asString(args.title) || asString(args.query) || null,
        eventId: asString(args.eventId) || null,
        limit: Math.min(Math.max(asInteger(args.limit) ?? 50, 1), 50),
        timezone,
      });

      const count = result.events.length;

      return {
        content: toolOk({
          count,
          events: result.events.map(serializeEvent),
          window: {
            from: new Date(result.from).toISOString(),
            to: new Date(result.to).toISOString(),
          },
          truncated: result.truncated,
        }),
        trace:
          count === 0
            ? 'Searched Orbit Calendar · no events found'
            : `Searched Orbit Calendar · ${count} event${count === 1 ? '' : 's'}`,
      };
    } catch (error) {
      return failure(
        error instanceof CalendarError
          ? error.message
          : 'Could not search the calendar.'
      );
    }
  },
};

function allDayStartFromInput(
  value: unknown,
  timezone: string
): { dateKey: string } | { error: string } {
  const text = asString(value).trim();

  if (!text) {
    return { error: 'start is required.' };
  }

  const dateKey = normalizeDateKey(text);

  if (dateKey) {
    return { dateKey };
  }

  const instant = parseCalendarInstant(text, timezone);

  if (instant === null) {
    return { error: 'start must be an ISO date or timestamp.' };
  }

  return { dateKey: timeZoneDateKey(instant, timezone) };
}

function allDayEndFromInput(
  value: unknown,
  timezone: string,
  startKey: string
): { dateKey: string } | { error: string } {
  if (value === undefined || value === null || value === '') {
    return { dateKey: addDaysToDateKey(startKey, 1) };
  }

  const text = asString(value).trim();
  const dateKey = normalizeDateKey(text);

  if (dateKey) {
    return { dateKey };
  }

  const instant = parseCalendarInstant(text, timezone);

  if (instant === null) {
    return { error: 'end must be an ISO date or timestamp.' };
  }

  return { dateKey: timeZoneDateKey(instant, timezone) };
}

const createCalendarTool: AgentTool = {
  definition: {
    name: 'calendar_create',
    description:
      'Create an event in the user’s local Orbit Calendar. Use ISO 8601 times. If end is omitted the event lasts one hour. Set all_day for a floating local date. Add rrule to repeat a series. Always confirm the saved event in the reply.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Event title, 1-200 characters.',
        },
        start: {
          type: 'string',
          description:
            'Start as ISO 8601 local time or with an offset, e.g. 2026-11-20T17:00:00. For all-day use YYYY-MM-DD.',
        },
        end: {
          type: 'string',
          description:
            'Optional end as ISO 8601. Defaults to one hour after start; for all-day, defaults to the next date.',
        },
        all_day: {
          type: 'boolean',
          description: 'True for a floating local-date event with no clock time.',
        },
        timezone: {
          type: 'string',
          description: 'IANA timezone. Defaults to the device timezone.',
        },
        notes: { type: 'string', description: 'Optional notes, up to 5,000 characters.' },
        location: { type: 'string', description: 'Optional location.' },
        remind_minutes: {
          type: 'integer',
          description: 'Optional reminder minutes before the start.',
        },
        rrule: {
          type: 'string',
          description:
            'Optional RRULE for a repeating series, e.g. FREQ=WEEKLY;BYDAY=MO,WE or FREQ=DAILY;INTERVAL=2. Supports DAILY, WEEKLY, MONTHLY, YEARLY, INTERVAL, COUNT, UNTIL and weekly BYDAY, capped at 500 occurrences.',
        },
      },
      required: ['title', 'start'],
      additionalProperties: false,
    },
  },
  meta: { source: 'builtin', permissions: ['calendar.write'] },
  async execute({ db, userId }, args) {
    try {
      const title = asString(args.title).trim();
      const timezone = resolveTimeZone(asString(args.timezone) || null);
      const allDay = args.all_day === true;

      if (!title) {
        return failure('title is required.');
      }

      let startAt: number;
      let endAt: number | undefined;

      if (allDay) {
        const start = allDayStartFromInput(args.start, timezone);

        if ('error' in start) {
          return failure(start.error);
        }

        const end = allDayEndFromInput(args.end, timezone, start.dateKey);

        if ('error' in end) {
          return failure(end.error);
        }

        startAt = dateKeyToUtcStart(start.dateKey);
        endAt = dateKeyToUtcStart(end.dateKey);
      } else {
        const startText = asString(args.start).trim();

        if (isDateOnly(startText)) {
          return failure('Timed events need a start time. Use all_day true for a date-only event.');
        }

        const parsedStart = parseCalendarInstant(startText, timezone);

        if (parsedStart === null) {
          return failure('start must be a valid ISO 8601 time.');
        }

        startAt = parsedStart;

        if (args.end !== undefined && args.end !== null && args.end !== '') {
          const parsedEnd = parseCalendarInstant(args.end, timezone);

          if (parsedEnd === null) {
            return failure('end must be a valid ISO 8601 time.');
          }

          endAt = parsedEnd;
        }
      }

      const created = await createCalendarEvent(db, userId, {
        title,
        notes: asString(args.notes) || null,
        location: asString(args.location) || null,
        startAt,
        endAt: endAt ?? startAt + CALENDAR_HOUR_MS,
        allDay,
        timezone,
        remindMinutes:
          args.remind_minutes === null || args.remind_minutes === undefined
            ? null
            : asInteger(args.remind_minutes),
        rrule: asString(args.rrule) || null,
        source: 'agent',
      });
      const saved = await syncReminderSafely(
        db,
        userId,
        created,
        created.remindMinutes !== null
      );

      return {
        content: toolOk({ event: serializeEvent(saved) }),
        trace: `Created “${saved.title}” · ${formatCalendarEventWhen(saved)}`,
      };
    } catch (error) {
      return failure(
        error instanceof CalendarError
          ? error.message
          : 'Could not create the event.'
      );
    }
  },
};

const updateCalendarTool: AgentTool = {
  definition: {
    name: 'calendar_update',
    description:
      'Update a local Orbit Calendar event. Pass eventId from calendar_search. Omit fields to keep them unchanged. Changing only the start keeps the existing duration.',
    parameters: {
      type: 'object',
      properties: {
        eventId: { type: 'string', description: 'The event id from calendar_search.' },
        title: { type: 'string', description: 'New title, 1-200 characters.' },
        start: {
          type: 'string',
          description: 'New start as ISO 8601 local time, offset, or YYYY-MM-DD for all-day.',
        },
        end: {
          type: 'string',
          description: 'New end as ISO 8601. Defaults to preserving the duration.',
        },
        all_day: {
          type: 'boolean',
          description: 'Switch between timed and all-day. Send start/end with this.',
        },
        timezone: { type: 'string', description: 'IANA timezone for this event.' },
        notes: { type: 'string', description: 'New notes; empty string clears them.' },
        location: { type: 'string', description: 'New location; empty string clears it.' },
        remind_minutes: {
          type: 'integer',
          description: 'Reminder minutes before the start. Send null to clear.',
        },
        rrule: {
          type: 'string',
          description:
            'New RRULE for the whole series. Send an empty string to stop repeating. Edits apply to every occurrence.',
        },
      },
      required: ['eventId'],
      additionalProperties: false,
    },
  },
  meta: { source: 'builtin', permissions: ['calendar.write'] },
  async execute({ db, userId }, args) {
    const eventId = asString(args.eventId).trim();

    if (!eventId) {
      return failure('eventId is required.');
    }

    try {
      const existing = await getCalendarEvent(db, userId, eventId);

      if (!existing) {
        return failure('Event not found. Use calendar_search to find its id.');
      }

      const timezone = resolveTimeZone(
        asString(args.timezone) || existing.timezone
      );
      const patch: Parameters<typeof updateCalendarEvent>[3] = {};

      if (typeof args.title === 'string') {
        patch.title = args.title;
      }

      if (args.notes !== undefined) {
        patch.notes = asString(args.notes) || null;
      }

      if (args.location !== undefined) {
        patch.location = asString(args.location) || null;
      }

      if (args.timezone !== undefined) {
        patch.timezone = timezone;
      }

      if (args.remind_minutes !== undefined) {
        patch.remindMinutes =
          args.remind_minutes === null ? null : asInteger(args.remind_minutes);
      }

      if (args.rrule !== undefined) {
        patch.rrule = asString(args.rrule) || null;
      }

      const allDay =
        args.all_day === undefined ? existing.allDay : args.all_day === true;

      if (args.start !== undefined) {
        const startText = asString(args.start).trim();

        if (allDay) {
          const start = allDayStartFromInput(startText, timezone);

          if ('error' in start) {
            return failure(start.error);
          }

          patch.startAt = dateKeyToUtcStart(start.dateKey);
        } else {
          if (isDateOnly(startText)) {
            return failure('Timed events need a start time. Set all_day true for a date-only event.');
          }

          const parsed = parseCalendarInstant(startText, timezone);

          if (parsed === null) {
            return failure('start must be a valid ISO 8601 time.');
          }

          patch.startAt = parsed;
        }
      }

      if (args.end !== undefined && args.end !== null && args.end !== '') {
        if (allDay) {
          const startKey = utcDateKeyForAllDayPatch(patch.startAt, existing.startAt);
          const end = allDayEndFromInput(args.end, timezone, startKey);

          if ('error' in end) {
            return failure(end.error);
          }

          patch.endAt = dateKeyToUtcStart(end.dateKey);
        } else {
          const parsed = parseCalendarInstant(args.end, timezone);

          if (parsed === null) {
            return failure('end must be a valid ISO 8601 time.');
          }

          patch.endAt = parsed;
        }
      } else if (args.all_day !== undefined && allDay && patch.startAt !== undefined) {
        patch.endAt = patch.startAt + 24 * 60 * 60 * 1000;
      }

      if (args.all_day !== undefined) {
        patch.allDay = allDay;
      }

      const updated = await updateCalendarEvent(db, userId, eventId, patch);
      const saved = await syncReminderSafely(
        db,
        userId,
        updated,
        args.remind_minutes !== undefined && updated.remindMinutes !== null
      );

      return {
        content: toolOk({ event: serializeEvent(saved) }),
        trace: `Updated “${saved.title}” · ${formatCalendarEventWhen(saved)}`,
      };
    } catch (error) {
      return failure(
        error instanceof CalendarError
          ? error.message
          : 'Could not update the event.'
      );
    }
  },
};

function utcDateKeyForAllDayPatch(
  startAt: number | undefined,
  fallback: number
): string {
  return isoDateKey(startAt ?? fallback);
}

const deleteCalendarTool: AgentTool = {
  definition: {
    name: 'calendar_delete',
    description:
      'Permanently delete an event or an entire recurring series from the local Orbit Calendar. This needs explicit user approval every time.',
    parameters: {
      type: 'object',
      properties: {
        eventId: { type: 'string', description: 'The event id from calendar_search.' },
      },
      required: ['eventId'],
      additionalProperties: false,
    },
  },
  meta: { source: 'builtin', permissions: ['calendar.write'] },
  async execute({ db, userId }, args) {
    const eventId = asString(args.eventId).trim();

    if (!eventId) {
      return failure('eventId is required.');
    }

    try {
      const deleted = await deleteCalendarEvent(db, userId, eventId);

      try {
        await cancelCalendarEventReminder(deleted.notificationId);
      } catch (error) {
        console.warn('Could not cancel the calendar reminder.', error);
      }

      return {
        content: toolOk({ deleted: deleted.id, title: deleted.title }),
        trace: `Deleted “${deleted.title}”`,
      };
    } catch (error) {
      return failure(
        error instanceof CalendarError
          ? error.message
          : 'Could not delete the event.'
      );
    }
  },
};

export const CALENDAR_TOOLS: AgentTool[] = [
  searchCalendarTool,
  createCalendarTool,
  updateCalendarTool,
  deleteCalendarTool,
];
