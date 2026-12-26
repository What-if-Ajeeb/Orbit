import { searchCalendarEvents } from '@/engine/calendar/calendar';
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
  readString,
  registerPluginTools,
} from '@/engine/plugins/native/helpers';

import { findFreeSlots } from './freeSlots';

export const SCHEDULER_PLUS_PLUGIN_ID = 'orbit.builtin.scheduler-plus';

export const schedulerPlusManifest: PluginManifest = seedPluginManifest({
  pluginId: SCHEDULER_PLUS_PLUGIN_ID,
  name: 'ORBIT Scheduler Plus',
  version: '1.0.0',
  description:
    'Read-only calendar utilities: find free slots inside working hours without creating events.',
  category: 'automation',
  icon: 'calendar-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android', 'ios', 'web'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-scheduler-plus' },
  permissions: ['ai.invoke', 'calendar.read'],
  capabilities: ['tools.ai'],
  dependencies: [{ pluginId: 'orbit.core.tools', version: '^1.0.0' }],
  lifecycleHooks: ['onStart', 'onStop', 'onError'],
  dataSchemaVersion: 1,
});

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(value: string, field: string): number {
  const trimmed = value.trim();
  const dateOnly = DATE_ONLY.exec(trimmed);

  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const date = new Date(year, month - 1, day, 0, 0, 0, 0);

    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      throw new Error(`${field} must be a valid ISO date.`);
    }

    return date.getTime();
  }

  const parsed = Date.parse(trimmed);

  if (!Number.isFinite(parsed)) {
    throw new Error(`${field} must be an ISO date or date-time.`);
  }

  return parsed;
}

function slotLabel(start: number): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(start));
}

const FREE_SLOTS_OUTPUT_SCHEMA = nativeOutputSchema({
  from: { type: 'string' },
  to: { type: 'string' },
  durationMinutes: { type: 'integer' },
  busyCount: { type: 'integer' },
  slots: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        startAt: { type: 'string' },
        endAt: { type: 'string' },
        label: { type: 'string' },
      },
      required: ['startAt', 'endAt', 'label'],
      additionalProperties: false,
    },
  },
});

const findFreeSlotsTool = nativeTool('find_free_slots', {
  name: 'find_free_slots',
  description:
    'Find free calendar slots inside working hours for a date window. Read-only: it never creates or changes events.',
  permissions: ['calendar.read'],
  parameters: objectSchema(
    {
      from: { type: 'string' },
      to: { type: 'string' },
      durationMinutes: { type: 'integer', minimum: 15, maximum: 480 },
      dayStartHour: { type: 'integer', minimum: 0, maximum: 23 },
      dayEndHour: { type: 'integer', minimum: 1, maximum: 24 },
    },
    ['from', 'to']
  ),
  outputSchema: FREE_SLOTS_OUTPUT_SCHEMA,
  async execute(args, context) {
    const fromText = readString(args, 'from', { required: true, maxLength: 80 })!;
    const toText = readString(args, 'to', { required: true, maxLength: 80 })!;
    const from = parseDate(fromText, 'from');
    const to = parseDate(toText, 'to');
    const durationMinutes =
      readNumber(args, 'durationMinutes', { min: 15, max: 480 }) ?? 30;
    const dayStartHour = readNumber(args, 'dayStartHour', { min: 0, max: 23 });
    const dayEndHour = readNumber(args, 'dayEndHour', { min: 1, max: 24 });
    const calendar = await searchCalendarEvents(context.db, context.userId, {
      from,
      to,
      limit: 100,
    });
    const slots = findFreeSlots({
      from,
      to,
      busy: calendar.events.map((event) => ({ start: event.startAt, end: event.endAt })),
      durationMs: durationMinutes * 60_000,
      ...(dayStartHour !== undefined ? { dayStartHour } : {}),
      ...(dayEndHour !== undefined ? { dayEndHour } : {}),
    });

    return {
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      durationMinutes,
      busyCount: calendar.events.length,
      slots: slots.map((slot) => ({
        startAt: new Date(slot.start).toISOString(),
        endAt: new Date(slot.end).toISOString(),
        label: slotLabel(slot.start),
      })),
    };
  },
});

export const schedulerPlusImplementation: PluginImplementation = {
  hooks: {
    onStart() {
      console.log('[plugin:orbit.builtin.scheduler-plus] scheduler plus started');
    },
    onStop() {
      console.log('[plugin:orbit.builtin.scheduler-plus] scheduler plus stopped');
    },
    onError() {
      console.warn('[plugin:orbit.builtin.scheduler-plus] scheduler plus reported an error');
    },
  },
  async activate(sdk) {
    await registerPluginTools(sdk, [findFreeSlotsTool]);
  },
};

export const SCHEDULER_PLUS_TOOL_NAMES = ['find_free_slots'] as const;
