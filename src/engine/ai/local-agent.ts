import type { SQLiteDatabase } from 'expo-sqlite';

import type { AgentTaskVerification, RuntimeFileExport } from '@/engine/agent-runtime/types';
import { verified } from '@/engine/agent-runtime/verification';
import { ORBIT_SHORT_GREETING } from '@/engine/chat/orbit-greeting';

import {
  CALENDAR_HOUR_MS,
  createCalendarEvent,
  deleteCalendarEvent,
  formatCalendarEventWhen,
  getDeviceTimeZone,
  searchCalendarEvents,
  updateCalendarEvent,
  type CalendarEvent,
} from '@/engine/calendar/calendar';
import { importCalendarIcs, prepareCalendarIcsExport } from '@/engine/calendar/calendar-ics';
import {
  isCalendarExportIntent,
  isCalendarIcsAttachment,
  isCalendarImportIntent,
} from '@/engine/calendar/calendar-ics-intent';
import { addDays, formatDue, parseTaskText, startOfDay } from '@/shared/utils/dates';
import { completeTask, createTask, listTasks } from '@/engine/tasks/tasks';
import type { LlmAttachment } from '@/engine/ai/types';

export type LocalAgentResult = {
  reply: string;
  traces: string[];
  verification?: AgentTaskVerification;
  fileExports?: RuntimeFileExport[];
};

export type LocalToolExecutor = (
  toolName:
    | 'list_tasks'
    | 'complete_task'
    | 'create_task'
    | 'calendar_search'
    | 'calendar_create'
    | 'calendar_update'
    | 'calendar_delete',
  args: Record<string, unknown>
) => Promise<{ content: string; success: boolean; trace?: string; error?: string }>;

const HELP_TEXT = `Main abhi system mode me hoon — tasks aur reminders local pe chalte hain, koi cloud API key zaroori nahi.

Ye commands chalte hain:
• "Add task pay electricity bill tomorrow 5pm"
• "Kal subah 5 baje meeting set kar do"
• "Meeting har hafte 5 baje, 30 min pehle reminder"
• ".ics calendar file attach karke import karo"
• "Calendar export karo"
• "Remind me to call mom at 7pm"
• "What's pending?"
• "Complete 3"

Phone pe Ollama chal raha ho to Settings → AI se on-device model connect karo; natural chat wahan se open hoga. Cloud key optional hai.`;

type LocalTask = { id: number; title: string; dueAt: number | null; remindAt: number | null };

function extractCreateText(text: string): { text: string; reminder: boolean } | null {
  const patterns: { pattern: RegExp; reminder: boolean }[] = [
    { pattern: /^(?:please\s+)?remind me\s+(?:to|about|that)\s+(.+)$/i, reminder: true },
    { pattern: /^(?:please\s+)?reminder\s*[:\-–]?\s*(.+)$/i, reminder: true },
    { pattern: /^(.+?)\s+yaad\s+dila(?:o|na|do)\s*[?.!]*$/i, reminder: true },
    { pattern: /^(.+?)\s+(?:ka\s+)?reminder\s+(?:laga|set|bana)\s*(?:do|de)?\s*[?.!]*$/i, reminder: true },
    {
      pattern:
        /^(?:add|create|make|new)\s+(?:a\s+|an\s+|one\s+)?(?:task|todo|reminder)?\s*[:\-–]?\s*(.+)$/i,
      reminder: false,
    },
    { pattern: /^(?:task|todo)\s*[:\-–]\s*(.+)$/i, reminder: false },
    { pattern: /^(.+?)\s+(?:ka\s+)?task\s+(?:bana|add|lagao|daal)\s*(?:do|de)?\s*[?.!]*$/i, reminder: false },
  ];

  for (const entry of patterns) {
    const match = text.match(entry.pattern);

    if (match?.[1]?.trim()) {
      return { text: match[1].trim(), reminder: entry.reminder };
    }
  }

  return null;
}

function isGreeting(text: string): boolean {
  return /^(?:hi|hello|hey|namaste|namaskar|hola|yo)\b[!. ]*$/i.test(text.trim());
}

function isAcknowledgement(text: string): boolean {
  return /^(?:thanks|thank you|ok|okay|cool|great|nice|perfect|sounds good|haan|theek hai|shukriya|dhanyavad)[!. ]*$/i.test(
    text.trim()
  );
}

function parseLocalTimestamp(value: unknown): number | null {
  if (typeof value !== 'string' || !value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function tasksFromTool(content: string): LocalTask[] {
  try {
    const parsed = JSON.parse(content) as {
      ok?: unknown;
      tasks?: Record<string, unknown>[];
    };
    if (parsed.ok !== true || !Array.isArray(parsed.tasks)) return [];
    return parsed.tasks
      .map((entry) => ({
        id: typeof entry.id === 'number' ? entry.id : Number(entry.id),
        title: typeof entry.title === 'string' ? entry.title : '',
        dueAt: parseLocalTimestamp(entry.due_at),
        remindAt: parseLocalTimestamp(entry.remind_at),
      }))
      .filter((task) => Number.isInteger(task.id) && task.id > 0 && Boolean(task.title));
  } catch {
    return [];
  }
}

function titleFromTool(content: string): string {
  try {
    const parsed = JSON.parse(content) as {
      ok?: unknown;
      task?: { title?: unknown };
    };
    return parsed.ok === true && typeof parsed.task?.title === 'string' ? parsed.task.title : '';
  } catch {
    return '';
  }
}

async function listLocalTasks(
  db: SQLiteDatabase,
  userId: number,
  execute?: LocalToolExecutor
): Promise<LocalTask[]> {
  if (!execute) {
    const tasks = await listTasks(db, userId, { status: 'open', limit: 50 });
    return tasks.map((task) => ({
      id: task.id,
      title: task.title,
      dueAt: task.dueAt,
      remindAt: task.remindAt,
    }));
  }

  const result = await execute('list_tasks', { status: 'open', limit: 50 });
  return result.success ? tasksFromTool(result.content) : [];
}

type LocalCalendarEvent = {
  id: string;
  title: string;
  whenLabel: string;
  startAt: number | null;
};

type CalendarExtras = {
  rrule: string | null;
  remindMinutes: number | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function isCalendarPhrase(text: string): boolean {
  return /\b(?:calendar|event|events|meeting|meetings|appointment|appointments|schedule)\b/i.test(
    text
  );
}

function hasCalendarTime(text: string): boolean {
  return (
    /\b\d{1,2}(?::\d{2})?\s*(?:baje|bje|a\.?m\.?|p\.?m\.?)\b/i.test(text) ||
    /\b\d{1,2}:\d{2}\b/.test(text) ||
    /\b(?:today|aaj|tomorrow|kal|parso|day after tomorrow|subah|morning|dopahar|afternoon|shaam|evening|raat|night)\b/i.test(
      text
    )
  );
}

/** A date alone is not enough to schedule a timed event; a clock is needed. */
function hasCalendarClock(text: string): boolean {
  return (
    /\b\d{1,2}(?::\d{2})?\s*(?:baje|bje|a\.?m\.?|p\.?m\.?)\b/i.test(text) ||
    /\b\d{1,2}:\d{2}\b/.test(text) ||
    /\b(?:subah|morning|dopahar|afternoon|shaam|evening|raat|night|tonight)\b/i.test(
      text
    )
  );
}

function isCalendarListIntent(text: string): boolean {
  return (
    (/\b(?:calendar|events?|meetings?|appointments?)\b/i.test(text) &&
      /\b(?:dikhao|dikha|batao|list|show|kya|kaunse|what|upcoming)\b/i.test(text)) ||
    /\b(?:kal|aaj|parso|today|tomorrow)\s+ke?\s+(?:events?|meetings?)\b/i.test(text)
  );
}

function calendarDeleteTitle(text: string): string | null {
  const patterns = [
    /^(?:please\s+)?(?:cancel|delete|remove|hatao|hata)\s+(?:the\s+)?(?:event\s+|meeting\s+)?(.+)$/i,
    /^(.+?)\s+(?:ko\s+)?(?:cancel|delete|remove|hatao|hata\s+do)\s*(?:kar\s*do|karo|do|de)?\s*[?.!]*$/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    const title = match?.[1]?.replace(/^["'“”]|["'“”]$/g, '').trim();

    if (title) {
      return title;
    }
  }

  return null;
}

function stripCalendarIntent(text: string): string {
  return text
    .replace(
      /[,;]?\s*(?:set|schedule|create|add|save|fix|lagao|laga\s+do|lagado|rakhni|rakhna|rakho|rakh|banao|bana\s+do)\s*(?:kar\s*do|karo|kar\s*de|do|de)?\s*[?.!]*$/i,
      ''
    )
    .replace(
      /[,;]?\s*(?:kar\s*do|karo|kar\s*de|badal\s*do|update\s*kar\s*do|reschedule\s*kar\s*do)\s*[?.!]*$/i,
      ''
    )
    .replace(/\s+(?:hai|he|h|hain)\s*[?.!]*$/i, '')
    .trim();
}

const RECURRENCE_PHRASES: { pattern: RegExp; rrule: string }[] = [
  { pattern: /\b(?:every\s+day|har\s+roz|roz)\b/i, rrule: 'FREQ=DAILY' },
  { pattern: /\b(?:every\s+week|har\s+hafte|har\s+hafta)\b/i, rrule: 'FREQ=WEEKLY' },
  { pattern: /\b(?:every\s+month|har\s+mahine|har\s+mahina)\b/i, rrule: 'FREQ=MONTHLY' },
  { pattern: /\b(?:every\s+year|har\s+saal)\b/i, rrule: 'FREQ=YEARLY' },
];

const BARE_RECURRENCE: Record<string, string> = {
  daily: 'FREQ=DAILY',
  weekly: 'FREQ=WEEKLY',
  monthly: 'FREQ=MONTHLY',
  yearly: 'FREQ=YEARLY',
  annually: 'FREQ=YEARLY',
};

const REPEAT_MARKER_RE = /\b(?:repeat(?:s|ing)?|recurring|recurrence)\b/i;

function calendarRecurrenceFromText(text: string): string | null {
  for (const entry of RECURRENCE_PHRASES) {
    if (entry.pattern.test(text)) {
      return entry.rrule;
    }
  }

  // Bare words such as "daily" are common event titles, so only treat them as
  // recurrence when the user also says "repeat" or "recurring".
  const bare = /\b(daily|weekly|monthly|yearly|annually)\b/i.exec(text);

  if (bare && REPEAT_MARKER_RE.test(text)) {
    return BARE_RECURRENCE[bare[1]!.toLowerCase()] ?? null;
  }

  return null;
}

function calendarReminderFromText(text: string): number | null {
  const minutes = /\b(\d{1,4})\s*(?:min|mins|minute|minutes)\s*(?:pehle|before)\b/i.exec(
    text
  );

  if (minutes) {
    return Number(minutes[1]);
  }

  const hours = /\b(\d{1,3})\s*(?:hour|hours|hr|hrs|ghanta|ghante)\s*(?:pehle|before)\b/i.exec(
    text
  );

  return hours ? Number(hours[1]) * 60 : null;
}

function stripCalendarExtras(text: string, recurring: boolean): string {
  let result = text;

  if (recurring) {
    result = result
      .replace(
        /\b(?:every\s+day|har\s+roz|roz|every\s+week|har\s+hafte|har\s+hafta|every\s+month|har\s+mahine|har\s+mahina|every\s+year|har\s+saal)\b/gi,
        ''
      )
      .replace(/\b(?:daily|weekly|monthly|yearly|annually)\b/gi, '')
      .replace(/\b(?:repeat(?:s|ing)?|recurring|recurrence)\b/gi, '');
  }

  return result
    .replace(
      /\b\d{1,4}\s*(?:min|mins|minute|minutes|hour|hours|hr|hrs|ghanta|ghante)\s*(?:pehle|before)\b/gi,
      ''
    )
    .replace(/\breminders?\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function calendarListWindow(text: string): { from: number; to: number } {
  const now = Date.now();
  const lower = text.toLowerCase();

  if (/\b(?:parso|day after tomorrow)\b/.test(lower)) {
    const from = addDays(startOfDay(now), 2);
    return { from, to: addDays(from, 1) };
  }

  if (/\b(?:tomorrow|kal)\b/.test(lower)) {
    const from = addDays(startOfDay(now), 1);
    return { from, to: addDays(from, 1) };
  }

  if (/\b(?:today|aaj)\b/.test(lower)) {
    const from = startOfDay(now);
    return { from, to: addDays(from, 1) };
  }

  return { from: startOfDay(now), to: startOfDay(now) + 7 * DAY_MS };
}

function calendarEventsFromTool(content: string): LocalCalendarEvent[] {
  try {
    const parsed = JSON.parse(content) as {
      ok?: unknown;
      events?: Record<string, unknown>[];
    };

    if (parsed.ok !== true || !Array.isArray(parsed.events)) {
      return [];
    }

    return parsed.events
      .map((entry) => ({
        id: typeof entry.id === 'string' ? entry.id : '',
        title: typeof entry.title === 'string' ? entry.title : '',
        whenLabel:
          typeof entry.when_label === 'string' && entry.when_label
            ? entry.when_label
            : 'Scheduled',
        startAt: parseLocalTimestamp(entry.start_at),
      }))
      .filter((event) => Boolean(event.id && event.title));
  } catch {
    return [];
  }
}

function singleCalendarEventFromTool(content: string): LocalCalendarEvent | null {
  try {
    const parsed = JSON.parse(content) as {
      ok?: unknown;
      event?: Record<string, unknown>;
    };

    if (parsed.ok !== true || !parsed.event) {
      return null;
    }

    return {
      id: typeof parsed.event.id === 'string' ? parsed.event.id : '',
      title: typeof parsed.event.title === 'string' ? parsed.event.title : '',
      whenLabel:
        typeof parsed.event.when_label === 'string' && parsed.event.when_label
          ? parsed.event.when_label
          : 'Scheduled',
      startAt: parseLocalTimestamp(parsed.event.start_at),
    };
  } catch {
    return null;
  }
}

function toLocalCalendarEvent(event: CalendarEvent): LocalCalendarEvent {
  return {
    id: event.id,
    title: event.title,
    whenLabel: formatCalendarEventWhen(event),
    startAt: event.startAt,
  };
}

async function searchLocalCalendar(
  db: SQLiteDatabase,
  userId: number,
  input: { from: number; to: number; query?: string; limit?: number },
  execute?: LocalToolExecutor
): Promise<LocalCalendarEvent[]> {
  if (!execute) {
    const result = await searchCalendarEvents(db, userId, {
      from: input.from,
      to: input.to,
      query: input.query ?? null,
      limit: input.limit ?? 50,
    });
    return result.events.map(toLocalCalendarEvent);
  }

  const result = await execute('calendar_search', {
    from: new Date(input.from).toISOString(),
    to: new Date(input.to).toISOString(),
    ...(input.query ? { query: input.query } : {}),
    limit: input.limit ?? 50,
  });

  return result.success ? calendarEventsFromTool(result.content) : [];
}

async function findCalendarEventByTitle(
  db: SQLiteDatabase,
  userId: number,
  title: string,
  execute?: LocalToolExecutor
): Promise<LocalCalendarEvent | null> {
  const now = Date.now();
  const events = await searchLocalCalendar(
    db,
    userId,
    { from: addDays(now, -1), to: addDays(now, 366), query: title, limit: 50 },
    execute
  );

  if (events.length === 0) {
    return null;
  }

  const exact = events.find(
    (event) => event.title.trim().toLowerCase() === title.trim().toLowerCase()
  );

  return exact ?? events[0];
}

function importSummary(
  fileName: string,
  result: Awaited<ReturnType<typeof importCalendarIcs>>
): string {
  if (result.imported === 0) {
    const skipped = result.skipped
      ? ` (${result.skipped} already present ya skip hue)`
      : '';
    return `“${fileName}” me koi naya event import nahi hua${skipped}.`;
  }

  const details = [
    `${result.imported} event${result.imported === 1 ? '' : 's'} import ho gaye`,
  ];

  if (result.skipped > 0) {
    details.push(`${result.skipped} skip hue`);
  }

  if (result.invalid > 0) {
    details.push(`${result.invalid} invalid the`);
  }

  return `“${fileName}” se ${details.join(', ')}.`;
}

async function importCalendarAttachment(
  db: SQLiteDatabase,
  userId: number,
  attachment: LlmAttachment
): Promise<LocalAgentResult> {
  try {
    const result = await importCalendarIcs(db, userId, attachment.data);

    const now = Date.now();
    const hasUpcomingReminder = result.events.some(
      (event) => event.remindMinutes !== null && event.endAt > now
    );

    if (hasUpcomingReminder) {
      try {
        const { requestNotificationPermission } = await import('@/lib/notifications');
        const granted = await requestNotificationPermission();

        if (granted) {
          const { rebuildCalendarReminders } = await import('@/engine/calendar/calendar-reminders');
          await rebuildCalendarReminders(db, userId);
        }
      } catch (error) {
        console.warn('Could not schedule imported calendar reminders.', error);
      }
    }

    const warning = result.warnings[0] ? ` ${result.warnings[0]}` : '';

    return {
      reply: `${importSummary(attachment.name, result)}${warning}`,
      traces: [
        `calendar_import_ics: ${result.imported} imported, ${result.skipped} skipped, ${result.invalid} invalid`,
      ],
      verification: verified('Calendar file imported.', {
        imported: result.imported,
        skipped: result.skipped,
        invalid: result.invalid,
        file: attachment.name,
      }),
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Calendar file import nahi ho paya.';

    return {
      reply: `ICS import nahi ho paya: ${message}`,
      traces: ['calendar_import_ics: failed'],
      verification: {
        verified: false,
        status: 'failed',
        reason: message,
        evidence: { file: attachment.name },
      },
    };
  }
}

async function exportCalendarFile(
  db: SQLiteDatabase,
  userId: number
): Promise<LocalAgentResult> {
  try {
    const file = await prepareCalendarIcsExport(db, userId);

    if (!file) {
      return {
        reply: 'Calendar me abhi koi event nahi hai — export ke liye kuch nahi.',
        traces: ['calendar_export_ics: empty'],
        verification: verified('Calendar export checked; no events to export.', {
          events: 0,
        }),
      };
    }

    return {
      reply: `Calendar export ready — ${file.eventCount} events ka .ics file share sheet me khol raha hoon.`,
      traces: [`calendar_export_ics: ${file.eventCount} events, ${file.fileName}`],
      verification: verified('Calendar export file prepared.', {
        events: file.eventCount,
        file: file.fileName,
      }),
      fileExports: [
        { uri: file.uri, fileName: file.fileName, mimeType: file.mimeType },
      ],
    };
  } catch (error) {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Calendar export file nahi ban payi.';

    return {
      reply: `Calendar export nahi ho paya: ${message}`,
      traces: ['calendar_export_ics: failed'],
      verification: {
        verified: false,
        status: 'failed',
        reason: message,
        evidence: {},
      },
    };
  }
}

async function runCalendarFileAction(
  db: SQLiteDatabase,
  userId: number,
  text: string,
  attachments: LlmAttachment[]
): Promise<LocalAgentResult | null> {
  const calendarAttachment = attachments.find(
    (attachment) =>
      attachment.kind === 'document' &&
      Boolean(attachment.data.trim()) &&
      isCalendarIcsAttachment(attachment)
  );

  if (
    calendarAttachment &&
    (!text.trim() || isCalendarImportIntent(text))
  ) {
    return importCalendarAttachment(db, userId, calendarAttachment);
  }

  if (isCalendarExportIntent(text)) {
    return exportCalendarFile(db, userId);
  }

  return null;
}

export async function runLocalAgent(
  db: SQLiteDatabase,
  userId: number,
  text: string,
  execute?: LocalToolExecutor,
  hasGreeted = false,
  attachments: LlmAttachment[] = []
): Promise<LocalAgentResult> {
  const input = text.trim();

  const calendarAction = await runCalendarFileAction(
    db,
    userId,
    input,
    attachments
  );

  if (calendarAction) {
    return calendarAction;
  }

  if (!input) {
    return { reply: HELP_TEXT, traces: [] };
  }

  if (isGreeting(input)) {
    return {
      reply: hasGreeted
        ? ORBIT_SHORT_GREETING
        : `Namaste! Main Orbit hoon — system mode me tasks aur reminders manage kar sakta hoon.\n\n${HELP_TEXT}`,
      traces: [],
    };
  }

  if (isAcknowledgement(input)) {
    return { reply: '👍 Koi aur kaam ho to batao.', traces: [] };
  }

  const calendarEligible =
    isCalendarPhrase(input) &&
    !/\b(?:task|todo)\b/i.test(input) &&
    !/^(?:please\s+)?remind me\b/i.test(input);
  const calendarExtras = {
    rrule: calendarRecurrenceFromText(input),
    remindMinutes: calendarReminderFromText(input),
  };
  const calendarText = stripCalendarExtras(input, calendarExtras.rrule !== null);

  if (calendarEligible && isCalendarListIntent(input)) {
    return listCalendarFromText(db, userId, input, execute);
  }

  if (calendarEligible) {
    const deleteTitle = calendarDeleteTitle(calendarText);

    if (deleteTitle) {
      return deleteCalendarFromText(db, userId, deleteTitle, execute);
    }
  }

  if (calendarEligible) {
    const parsed = parseTaskText(stripCalendarIntent(calendarText));
    const hasExplicitUpdate =
      /\b(?:update|reschedule|change|badal)\b/i.test(input) ||
      (hasCalendarTime(input) &&
        /\b(?:kar\s*do|karo|kar\s*de)\s*[?.!]*$/i.test(input) &&
        !/\b(?:set|schedule|create|add|save)\b/i.test(input));

    if (hasExplicitUpdate) {
      if (parsed.dueAt === null || !hasCalendarClock(input)) {
        return {
          reply:
            'Naya time clear nahi hai. Batao event kis time pe karna hai, jaise "meeting 6 baje kar do".',
          traces: [],
        };
      }

      return updateCalendarFromText(db, userId, parsed, calendarExtras, execute);
    }

    if (parsed.dueAt !== null && !hasCalendarClock(input)) {
      return {
        reply:
          'Sirf date se time clear nahi hota. Event ka time batao, jaise "kal subah 5 baje meeting set kar do".',
        traces: [],
      };
    }

    if (parsed.dueAt !== null || hasCalendarTime(input)) {
      return createCalendarFromText(db, userId, parsed, calendarExtras, execute);
    }

    if (/\b(?:set|schedule|create|add)\b/i.test(input)) {
      return {
        reply:
          'Time clear nahi hai. Event ka time batao, jaise "kal subah 5 baje meeting set kar do" ya "20 Nov 3pm lunch".',
        traces: [],
      };
    }
  }

  if (
    /^(?:what(?:'s| is)\s+pending|pending(?: tasks?)?|list (?:my )?tasks?|show (?:my )?tasks?|mere tasks?|kya pending hai|tasks? (?:batao|dikhao|dikha do))\s*[?.!]*$/i.test(
      input
    )
  ) {
    const tasks = await listLocalTasks(db, userId, execute);

    if (tasks.length === 0) {
      return { reply: 'Koi open task nahi hai. Naya task add karna ho to bas likho.', traces: [] };
    }

    const lines = tasks.map((task, index) => {
      const when = task.remindAt ?? task.dueAt;
      return `${index + 1}. ${task.title}${when ? ` · ${formatDue(when)}` : ''}  (#${task.id})`;
    });

    return {
      reply: `${tasks.length} open task${tasks.length === 1 ? '' : 's'}:\n${lines.join('\n')}`,
      traces: [],
    };
  }

  const completeMatch =
    input.match(/^(?:mark|complete|finish|done)\s+(?:task\s+)?#?(\d+)(?:\s+(?:as\s+)?done)?\s*[?.!]*$/i) ??
    input.match(/^#?(\d+)\s+(?:done|complete|completed)\s*[?.!]*$/i);

  if (completeMatch) {
    const requested = Number(completeMatch[1]);

    try {
      const openTasks = await listLocalTasks(db, userId, execute);
      const target =
        openTasks.find((task) => task.id === requested) ?? openTasks[requested - 1];

      if (!target) {
        return {
          reply: `Task #${requested} nahi mila. "What's pending?" se list dekh lo.`,
          traces: [],
        };
      }

      let completedTitle = target.title;
      if (execute) {
        const result = await execute('complete_task', { task_id: target.id });
        if (!result.success) {
          return {
            reply: result.error || `Task #${requested} complete nahi ho paya.`,
            traces: [],
          };
        }
        completedTitle = titleFromTool(result.content) || target.title;
      } else {
        const task = await completeTask(db, userId, target.id);
        completedTitle = task.title;
      }

      return {
        reply: `Ho gaya — “${completedTitle}” complete mark kar diya. ✅`,
        traces: [`Completed “${completedTitle}”`],
      };
    } catch {
      return {
        reply: `Task #${requested} nahi mila. "What's pending?" se list dekh lo.`,
        traces: [],
      };
    }
  }

  const createIntent = extractCreateText(input);

  if (createIntent) {
    return createFromText(db, userId, createIntent.text, createIntent.reminder, execute);
  }

  // Never auto-save arbitrary text as a task. Only explicit task or reminder
  // phrasing above creates something; otherwise explain the local commands.
  return {
    reply: `Main is message se apne aap task nahi banata. Task save karne ke liye "add task ..." ya "remind me ..." likho.\n\nNatural chat ke liye phone pe Ollama model chalao (Settings → AI), ya cloud key optional rakho.`,
    traces: [],
  };
}

async function createFromText(
  db: SQLiteDatabase,
  userId: number,
  raw: string,
  reminder: boolean,
  execute?: LocalToolExecutor
): Promise<LocalAgentResult> {
  const parsed = parseTaskText(raw);
  const title = parsed.title || raw.trim();

  if (!title) {
    return { reply: HELP_TEXT, traces: [] };
  }

  const when = parsed.dueAt;

  if (execute) {
    const result = await execute('create_task', {
      title,
      ...(reminder ? {} : when ? { due_at: new Date(when).toISOString() } : {}),
      ...(reminder ? (when ? { remind_at: new Date(when).toISOString() } : {}) : {}),
    });

    if (!result.success) {
      return { reply: result.error || 'Task save nahi ho paya.', traces: [] };
    }
  } else {
    await createTask(db, userId, {
      title,
      dueAt: reminder ? null : when,
      remindAt: reminder ? when : null,
    });
  }

  const scheduleNote = reminder && !when
    ? ''
    : '';
  const whenNote = when ? ` · ${formatDue(when)}` : '';
  const reply = reminder && !when
    ? `Task “${title}” save ho gaya. Reminder ke liye time bhi batao, jaise: "remind me to call mom at 7pm".`
    : `Done — “${title}”${whenNote}${scheduleNote}.`;

  return {
    reply,
    traces: [`Created “${title}”${whenNote}`],
  };
}

async function listCalendarFromText(
  db: SQLiteDatabase,
  userId: number,
  input: string,
  execute?: LocalToolExecutor
): Promise<LocalAgentResult> {
  const window = calendarListWindow(input);
  const events = await searchLocalCalendar(db, userId, window, execute);

  if (events.length === 0) {
    return { reply: 'Is time window me koi event nahi hai.', traces: [] };
  }

  const lines = events.map(
    (event, index) => `${index + 1}. ${event.whenLabel} · ${event.title}`
  );

  return {
    reply: `${events.length} event${events.length === 1 ? '' : 's'}:\n${lines.join('\n')}`,
    traces: [],
  };
}

async function createCalendarFromText(
  db: SQLiteDatabase,
  userId: number,
  parsed: { title: string; dueAt: number | null },
  extras: CalendarExtras,
  execute?: LocalToolExecutor
): Promise<LocalAgentResult> {
  const title = parsed.title.trim();

  if (!title) {
    return { reply: 'Event ka title bhi batao.', traces: [] };
  }

  if (parsed.dueAt === null) {
    return {
      reply:
        'Time clear nahi hai. Event ka time batao, jaise "kal subah 5 baje meeting set kar do".',
      traces: [],
    };
  }

  const startAt = parsed.dueAt;
  const endAt = startAt + CALENDAR_HOUR_MS;
  const fallbackWhen = formatCalendarEventWhen({
    startAt,
    endAt,
    allDay: false,
    timezone: getDeviceTimeZone(),
  });

  let whenLabel = fallbackWhen;

  const reminderArgs =
    extras.remindMinutes === null ? {} : { remind_minutes: extras.remindMinutes };
  const recurrenceArgs = extras.rrule ? { rrule: extras.rrule } : {};

  if (execute) {
    const result = await execute('calendar_create', {
      title,
      start: new Date(startAt).toISOString(),
      end: new Date(endAt).toISOString(),
      ...recurrenceArgs,
      ...reminderArgs,
    });

    if (!result.success) {
      return { reply: result.error || 'Event save nahi ho paya.', traces: [] };
    }

    whenLabel = singleCalendarEventFromTool(result.content)?.whenLabel ?? fallbackWhen;
  } else {
    const event = await createCalendarEvent(db, userId, {
      title,
      startAt,
      endAt,
      ...(extras.rrule ? { rrule: extras.rrule } : {}),
      ...(extras.remindMinutes === null ? {} : { remindMinutes: extras.remindMinutes }),
      source: 'agent',
    });
    whenLabel = formatCalendarEventWhen(event);
  }

  const repeatNote = extras.rrule ? ' aur repeat hoga' : '';
  const reminderNote =
    extras.remindMinutes === null
      ? ''
      : ` ${extras.remindMinutes} min pehle reminder set hai.`;

  return {
    reply: `Done — “${title}” ${whenLabel} pe set ho gaya${repeatNote}.${reminderNote}`,
    traces: [`Created “${title}” · ${whenLabel}`],
  };
}

async function updateCalendarFromText(
  db: SQLiteDatabase,
  userId: number,
  parsed: { title: string; dueAt: number | null },
  extras: CalendarExtras,
  execute?: LocalToolExecutor
): Promise<LocalAgentResult> {
  const title = parsed.title.trim();

  if (!title) {
    return { reply: 'Kaunsa event update karna hai? Title batao.', traces: [] };
  }

  if (parsed.dueAt === null) {
    return {
      reply: `“${title}” ka naya time batao, jaise "meeting 6 baje kar do".`,
      traces: [],
    };
  }

  const target = await findCalendarEventByTitle(db, userId, title, execute);

  if (!target) {
    return {
      reply: `“${title}” naam ka event nahi mila. "Kal ke events dikhao" se list dekh lo.`,
      traces: [],
    };
  }

  const startAt = parsed.dueAt;
  const fallbackWhen = formatCalendarEventWhen({
    startAt,
    endAt: startAt + CALENDAR_HOUR_MS,
    allDay: false,
    timezone: getDeviceTimeZone(),
  });
  let whenLabel = fallbackWhen;
  let updatedTitle = target.title;

  const recurrenceArgs = extras.rrule ? { rrule: extras.rrule } : {};
  const reminderArgs =
    extras.remindMinutes === null ? {} : { remind_minutes: extras.remindMinutes };

  if (execute) {
    const result = await execute('calendar_update', {
      eventId: target.id,
      start: new Date(startAt).toISOString(),
      ...recurrenceArgs,
      ...reminderArgs,
    });

    if (!result.success) {
      return { reply: result.error || 'Event update nahi ho paya.', traces: [] };
    }

    const updated = singleCalendarEventFromTool(result.content);
    whenLabel = updated?.whenLabel ?? fallbackWhen;
    updatedTitle = updated?.title || target.title;
  } else {
    const updated = await updateCalendarEvent(db, userId, target.id, {
      startAt,
      ...(extras.rrule ? { rrule: extras.rrule } : {}),
      ...(extras.remindMinutes === null ? {} : { remindMinutes: extras.remindMinutes }),
    });
    whenLabel = formatCalendarEventWhen(updated);
    updatedTitle = updated.title;
  }

  return {
    reply: `Updated — “${updatedTitle}” ab ${whenLabel} pe hai.`,
    traces: [`Updated “${updatedTitle}” · ${whenLabel}`],
  };
}

async function deleteCalendarFromText(
  db: SQLiteDatabase,
  userId: number,
  title: string,
  execute?: LocalToolExecutor
): Promise<LocalAgentResult> {
  const target = await findCalendarEventByTitle(db, userId, title, execute);

  if (!target) {
    return {
      reply: `“${title}” naam ka event nahi mila. "Kal ke events dikhao" se list dekh lo.`,
      traces: [],
    };
  }

  if (execute) {
    const result = await execute('calendar_delete', { eventId: target.id });

    if (!result.success) {
      return { reply: result.error || 'Event delete nahi ho paya.', traces: [] };
    }
  } else {
    await deleteCalendarEvent(db, userId, target.id);
  }

  return {
    reply: `Deleted — “${target.title}” (${target.whenLabel}) calendar se hata diya.`,
    traces: [`Deleted “${target.title}”`],
  };
}
