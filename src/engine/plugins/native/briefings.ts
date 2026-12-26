import { getChannelStore } from '@/engine/channels/store';
import { searchCalendarEvents } from '@/engine/calendar/calendar';
import { listTasks } from '@/engine/tasks/tasks';
import { seedPluginManifest } from '@/engine/plugins/manifest-seed';
import type {
  PluginImplementation,
  PluginManifest,
} from '@/engine/plugins/types';
import {
  nativeOutputSchema,
  nativeTool,
  objectSchema,
  readNumber,
  registerPluginTools,
} from '@/engine/plugins/native/helpers';

import {
  formatEveningReport,
  formatMeetingPrep,
  formatMorningBrief,
} from './briefingText';

export const BRIEFINGS_PLUGIN_ID = 'orbit.builtin.briefings';

export const briefingsManifest: PluginManifest = seedPluginManifest({
  pluginId: BRIEFINGS_PLUGIN_ID,
  name: 'ORBIT Briefings',
  version: '1.0.0',
  description:
    'Builds morning, evening and meeting-prep briefs from your local calendar, tasks and channels. Read-only; delivery is left to the scheduler or the chat.',
  category: 'automation',
  icon: 'sunny-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android', 'ios', 'web'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-briefings' },
  permissions: ['ai.invoke'],
  capabilities: ['tools.ai'],
  dependencies: [{ pluginId: 'orbit.core.tools', version: '^1.0.0' }],
  lifecycleHooks: ['onStart', 'onStop', 'onError'],
  dataSchemaVersion: 1,
});

function startOfDay(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function addLocalDays(dayStart: number, days: number): number {
  const date = new Date(dayStart);
  date.setDate(date.getDate() + days);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

const MORNING_OUTPUT_SCHEMA = nativeOutputSchema({
  brief: { type: 'string' },
  eventCount: { type: 'integer' },
  taskCount: { type: 'integer' },
  unreadChannelCount: { type: 'integer' },
});

const morningBriefTool = nativeTool('morning_brief', {
  name: 'morning_brief',
  description:
    'Build one morning brief from today’s calendar, open tasks and unread channels. Read-only; it does not send a notification.',
  permissions: ['ai.invoke'],
  parameters: objectSchema({}),
  outputSchema: MORNING_OUTPUT_SCHEMA,
  async execute(_args, context) {
    const now = Date.now();
    const from = startOfDay(now);
    const [calendar, tasks, channels] = await Promise.all([
      searchCalendarEvents(context.db, context.userId, {
        from,
        to: addLocalDays(from, 1),
        limit: 20,
      }),
      listTasks(context.db, context.userId, { status: 'open', limit: 20 }),
      getChannelStore(context.db).listChannels(context.userId),
    ]);
    const unread = channels.filter((channel) => channel.unread);
    const brief = formatMorningBrief({
      now,
      events: calendar.events.map((event) => ({
        title: event.title,
        startAt: event.startAt,
        endAt: event.endAt,
        location: event.location,
      })),
      tasks: tasks.map((task) => ({
        title: task.title,
        dueAt: task.dueAt,
        priority: task.priority,
      })),
      channels: channels.map((channel) => ({ name: channel.name, unread: channel.unread })),
    });

    return {
      brief,
      eventCount: calendar.events.length,
      taskCount: tasks.length,
      unreadChannelCount: unread.length,
    };
  },
});

const EVENING_OUTPUT_SCHEMA = nativeOutputSchema({
  brief: { type: 'string' },
  doneCount: { type: 'integer' },
  openCount: { type: 'integer' },
  tomorrowCount: { type: 'integer' },
});

const eveningReportTool = nativeTool('evening_report', {
  name: 'evening_report',
  description:
    'Summarize what finished today, what is still open and tomorrow’s first events. Read-only.',
  permissions: ['ai.invoke'],
  parameters: objectSchema({}),
  outputSchema: EVENING_OUTPUT_SCHEMA,
  async execute(_args, context) {
    const now = Date.now();
    const from = startOfDay(now);
    const tomorrowFrom = addLocalDays(from, 1);
    const [done, open, tomorrow] = await Promise.all([
      listTasks(context.db, context.userId, { status: 'done', limit: 100 }),
      listTasks(context.db, context.userId, { status: 'open', limit: 20 }),
      searchCalendarEvents(context.db, context.userId, {
        from: tomorrowFrom,
        to: addLocalDays(from, 2),
        limit: 10,
      }),
    ]);
    const finishedToday = done.filter(
      (task) =>
        task.completedAt !== null &&
        task.completedAt >= from &&
        task.completedAt < tomorrowFrom
    );
    const brief = formatEveningReport({
      now,
      done: finishedToday.map((task) => ({ title: task.title })),
      open: open.map((task) => ({ title: task.title, dueAt: task.dueAt })),
      tomorrow: tomorrow.events.map((event) => ({
        title: event.title,
        startAt: event.startAt,
        endAt: event.endAt,
        location: event.location,
      })),
    });

    return {
      brief,
      doneCount: finishedToday.length,
      openCount: open.length,
      tomorrowCount: tomorrow.events.length,
    };
  },
});

const MEETING_OUTPUT_SCHEMA = nativeOutputSchema({
  found: { type: 'boolean' },
  brief: { type: 'string' },
});

const meetingPrepTool = nativeTool('meeting_prep', {
  name: 'meeting_prep',
  description:
    'Prepare a two-minute brief for the next meeting in the chosen window, using its calendar details and your open tasks. Read-only.',
  permissions: ['ai.invoke'],
  parameters: objectSchema({
    withinMinutes: { type: 'integer', minimum: 5, maximum: 240 },
  }),
  outputSchema: MEETING_OUTPUT_SCHEMA,
  async execute(args, context) {
    const withinMinutes =
      readNumber(args, 'withinMinutes', { min: 5, max: 240 }) ?? 60;
    const now = Date.now();
    const calendar = await searchCalendarEvents(context.db, context.userId, {
      from: now,
      to: now + withinMinutes * 60_000,
      limit: 10,
    });
    const event = calendar.events[0];

    if (!event) {
      return {
        found: false,
        brief: `No meeting in the next ${withinMinutes} minutes.`,
      };
    }

    const tasks = await listTasks(context.db, context.userId, { status: 'open', limit: 5 });

    return {
      found: true,
      brief: formatMeetingPrep({
        now,
        event: {
          title: event.title,
          startAt: event.startAt,
          endAt: event.endAt,
          location: event.location,
        },
        tasks: tasks.map((task) => ({ title: task.title })),
      }),
    };
  },
});

export const briefingsImplementation: PluginImplementation = {
  hooks: {
    onStart() {
      console.log('[plugin:orbit.builtin.briefings] briefings started');
    },
    onStop() {
      console.log('[plugin:orbit.builtin.briefings] briefings stopped');
    },
    onError() {
      console.warn('[plugin:orbit.builtin.briefings] briefings reported an error');
    },
  },
  async activate(sdk) {
    await registerPluginTools(sdk, [
      morningBriefTool,
      eveningReportTool,
      meetingPrepTool,
    ]);
  },
};

export const BRIEFINGS_TOOL_NAMES = [
  'morning_brief',
  'evening_report',
  'meeting_prep',
] as const;
