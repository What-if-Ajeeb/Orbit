export type BriefingEvent = {
  title: string;
  startAt: number;
  endAt: number;
  location?: string | null;
};

export type BriefingTask = {
  title: string;
  dueAt?: number | null;
  priority?: string | null;
};

export type BriefingChannel = {
  name: string;
  unread: boolean;
};

function time(ms: number, timezone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(ms));
}

function day(ms: number, timezone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(ms));
}

function eventLine(event: BriefingEvent, timezone?: string): string {
  const place = event.location?.trim() ? ` · ${event.location.trim()}` : '';
  return `- ${time(event.startAt, timezone)} ${event.title}${place}`;
}

function taskLine(task: BriefingTask, timezone?: string): string {
  const due = task.dueAt ? ` · due ${day(task.dueAt, timezone)} ${time(task.dueAt, timezone)}` : '';
  return `- ${task.title}${due}`;
}

function section(title: string, lines: string[], empty: string): string[] {
  return [title, ...(lines.length > 0 ? lines : [`- ${empty}`]), ''];
}

export function formatMorningBrief({
  now,
  timezone,
  events,
  tasks,
  channels,
}: {
  now: number;
  timezone?: string;
  events: BriefingEvent[];
  tasks: BriefingTask[];
  channels: BriefingChannel[];
}): string {
  const unread = channels.filter((channel) => channel.unread);
  const lines = [
    `Morning brief · ${day(now, timezone)}`,
    '',
    ...section('Today', events.map((event) => eventLine(event, timezone)), 'nothing scheduled'),
    ...section('Tasks', tasks.map((task) => taskLine(task, timezone)), 'nothing open'),
    ...section(
      'Channels',
      unread.map((channel) => `- # ${channel.name} has unread messages`),
      'nothing unread'
    ),
    'Start with the first item and I will take it from there.',
  ];

  return lines.join('\n').trim();
}

export function formatEveningReport({
  now,
  timezone,
  done,
  open,
  tomorrow,
}: {
  now: number;
  timezone?: string;
  done: BriefingTask[];
  open: BriefingTask[];
  tomorrow: BriefingEvent[];
}): string {
  const lines = [
    `Evening report · ${day(now, timezone)}`,
    '',
    ...section('Finished today', done.map((task) => `- ${task.title}`), 'nothing finished'),
    ...section('Still waiting', open.map((task) => taskLine(task, timezone)), 'nothing open'),
    ...section(
      'Tomorrow',
      tomorrow.map((event) => eventLine(event, timezone)),
      'nothing scheduled yet'
    ),
    'Rest well. I will keep the rest for tomorrow.',
  ];

  return lines.join('\n').trim();
}

export function formatMeetingPrep({
  now,
  timezone,
  event,
  tasks,
}: {
  now: number;
  timezone?: string;
  event: BriefingEvent;
  tasks: BriefingTask[];
}): string {
  const minutes = Math.max(0, Math.round((event.startAt - now) / 60_000));
  const lines = [
    `Meeting prep · starts in ${minutes} min`,
    '',
    `- ${event.title}`,
    `- ${day(event.startAt, timezone)} at ${time(event.startAt, timezone)}`,
    ...(event.location?.trim() ? [`- Where: ${event.location.trim()}`] : []),
    '',
    ...section(
      'Open tasks to mention',
      tasks.slice(0, 5).map((task) => `- ${task.title}`),
      'nothing open'
    ),
    'Two-minute check: read the last message, name the decision you need, and bring one open question.',
  ];

  return lines.join('\n').trim();
}
