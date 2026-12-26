import { SqlitePluginPersistence } from '@/engine/plugins/persistence';
import { PluginKeyValueStorage } from '@/engine/plugins/storage';
import { seedPluginManifest } from '@/engine/plugins/manifest-seed';
import type {
  PluginImplementation,
  PluginManifest,
} from '@/engine/plugins/types';
import {
  nativeHostTool,
  nativeOutputSchema,
  nativeTool,
  objectSchema,
  readBoolean,
  readEnum,
  readNumber,
  readString,
  registerPluginTools,
} from '@/engine/plugins/native/helpers';

import { rankInbox, type TriageMessage } from './mailTriage';
import {
  listFollowups,
  readFollowup,
  recordReminder,
  saveFollowup,
} from './followupStore';
import {
  DEFAULT_FOLLOWUP_AFTER_MS,
  stageFollowup,
  trackingId,
  type FollowupRecord,
  type ThreadMessage,
} from './followupTrackerState';

export const MAIL_ASSISTANT_PLUGIN_ID = 'orbit.builtin.mail-assistant';

export const mailAssistantManifest: PluginManifest = seedPluginManifest({
  pluginId: MAIL_ASSISTANT_PLUGIN_ID,
  name: 'ORBIT Mail Assistant',
  version: '1.0.0',
  description:
    'Reads and ranks inbox mail through the connected Gmail account. It never sends and never creates drafts by itself.',
  category: 'automation',
  icon: 'mail-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android', 'ios'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-mail-assistant' },
  permissions: ['ai.invoke', 'storage.read', 'storage.write'],
  capabilities: ['tools.ai', 'storage.namespaced'],
  dependencies: [{ pluginId: 'orbit.core.tools', version: '^1.0.0' }],
  lifecycleHooks: ['onStart', 'onStop', 'onError'],
  dataSchemaVersion: 1,
});

const INBOX_TRIAGE_OUTPUT_SCHEMA = nativeOutputSchema({
  query: { type: 'string' },
  count: { type: 'integer' },
  messages: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        subject: { type: 'string' },
        from: { type: 'string' },
        date: { type: 'string' },
        urgency: { type: 'integer' },
        needsReply: { type: 'boolean' },
        reasons: { type: 'array', items: { type: 'string' } },
        preview: { type: 'string' },
      },
      required: ['id', 'subject', 'from', 'date', 'urgency', 'needsReply', 'reasons'],
      additionalProperties: false,
    },
  },
});

const inboxTriageTool = nativeHostTool('inbox_triage', {
  name: 'inbox_triage',
  description:
    'Search and rank unanswered Gmail messages by urgency, with reply context. Read-only: it never sends and never creates drafts. Use google_gmail_draft after writing a reply.',
  permissions: ['ai.invoke'],
  parameters: objectSchema({
    query: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 10 },
  }),
  outputSchema: INBOX_TRIAGE_OUTPUT_SCHEMA,
  async execute(args, context) {
    if (typeof context.userId !== 'number') {
      throw new Error('Mail context is unavailable.');
    }

    const { gmailRead, gmailSearch } = await import('@/platform/connections/api');
    const query =
      readString(args, 'query', { maxLength: 300 }) ?? 'in:inbox is:unread';
    const limit = readNumber(args, 'limit', { min: 1, max: 10 }) ?? 5;
    const search = await gmailSearch(context.userId, { query, limit });
    const ids = Array.isArray(search.messages)
      ? (search.messages as { id?: unknown }[])
          .map((item) => (typeof item.id === 'string' ? item.id : ''))
          .filter(Boolean)
      : [];
    const loaded = await Promise.all(
      ids.map(async (id): Promise<TriageMessage> => {
        const message = await gmailRead(context.userId as number, { messageId: id });

        return {
          id: typeof message.id === 'string' ? message.id : id,
          subject: typeof message.subject === 'string' ? message.subject : '',
          from: typeof message.from === 'string' ? message.from : '',
          date: typeof message.date === 'string' ? message.date : '',
          body: typeof message.body === 'string' ? message.body : '',
        };
      })
    );
    const ranked = rankInbox(loaded, Date.now());

    return {
      query,
      count: ranked.length,
      messages: ranked.map((message) => ({
        id: message.id,
        subject: message.subject,
        from: message.from,
        date: message.date,
        urgency: message.urgency,
        needsReply: message.needsReply,
        reasons: message.reasons,
        preview: message.body.slice(0, 280),
      })),
    };
  },
});

const FOLLOWUP_OUTPUT_SCHEMA = nativeOutputSchema({
  action: { type: 'string' },
  checked: { type: 'integer' },
  waiting: { type: 'integer' },
  replied: { type: 'integer' },
  overdue: { type: 'integer' },
  dismissed: { type: 'integer' },
  failed: { type: 'integer' },
  errors: { type: 'array', items: { type: 'string' } },
  followups: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        threadId: { type: 'string' },
        subject: { type: 'string' },
        recipient: { type: 'string' },
        dueAt: { type: 'integer' },
        status: { type: 'string' },
        reminderCount: { type: 'integer' },
        lastReminderAt: { type: ['integer', 'null'] },
      },
      required: ['id', 'threadId', 'subject', 'recipient', 'dueAt', 'status', 'reminderCount'],
      additionalProperties: false,
    },
  },
  reminders: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        trackingId: { type: 'string' },
        subject: { type: 'string' },
        recipient: { type: 'string' },
        dueAt: { type: 'integer' },
        reminderCount: { type: 'integer' },
      },
      required: ['id', 'trackingId', 'subject', 'recipient', 'dueAt', 'reminderCount'],
      additionalProperties: false,
    },
  },
  dismissedId: { type: 'string' },
});

const followupTrackerTool = nativeTool('followup_tracker', {
  name: 'followup_tracker',
  description:
    'Track sent Gmail threads that are waiting for a reply using thread ids. It checks replies, persists reminder state, returns at most one reminder per day per thread, and can dismiss a tracked item. It never sends or drafts mail.',
  permissions: ['ai.invoke', 'storage.read', 'storage.write'],
  parameters: objectSchema({
    action: { type: 'string', enum: ['list', 'dismiss'] },
    trackingId: { type: 'string' },
    followUpAfterDays: { type: 'integer', minimum: 1, maximum: 30 },
    limit: { type: 'integer', minimum: 1, maximum: 10 },
    remind: { type: 'boolean' },
  }),
  outputSchema: FOLLOWUP_OUTPUT_SCHEMA,
  async execute(args, context) {
    const storage = new PluginKeyValueStorage(new SqlitePluginPersistence(context.db));
    const action = readEnum(args, 'action', ['list', 'dismiss'] as const, {
      defaultValue: 'list',
    })!;
    const now = Date.now();

    if (action === 'dismiss') {
      const id = readString(args, 'trackingId', { required: true, maxLength: 128 })!;
      const existing = await readFollowup(storage, context.userId, id);

      if (!existing) {
        throw new Error('No tracked follow-up has that id.');
      }

      await saveFollowup(storage, context.userId, {
        ...existing,
        status: 'dismissed',
        lastCheckedAt: now,
      });

      return {
        action,
        checked: 0,
        waiting: 0,
        replied: 0,
        overdue: 0,
        dismissed: 1,
        failed: 0,
        errors: [],
        followups: [],
        reminders: [],
        dismissedId: id,
      };
    }

    const { gmailRead, gmailSearch, gmailThreadRead } = await import(
      '@/platform/connections/api'
    );
    const days = readNumber(args, 'followUpAfterDays', { min: 1, max: 30 }) ?? 3;
    const limit = readNumber(args, 'limit', { min: 1, max: 10 }) ?? 5;
    const remind = readBoolean(args, 'remind', { defaultValue: true }) !== false;
    const search = await gmailSearch(context.userId, {
      query: `in:sent newer_than:${days + 7}d`,
      limit,
    });
    const ids = Array.isArray(search.messages)
      ? (search.messages as { id?: unknown }[])
          .map((item) => (typeof item.id === 'string' ? item.id : ''))
          .filter(Boolean)
      : [];
    const records: FollowupRecord[] = [];
    const errors: string[] = [];

    for (const id of ids) {
      try {
        const sent = await gmailRead(context.userId, { messageId: id });
        const threadId = typeof sent.threadId === 'string' ? sent.threadId : '';

        if (!threadId) {
          errors.push(`${id}: no thread id`);
          continue;
        }

        const data = await gmailThreadRead(context.userId, threadId);
        const messages: ThreadMessage[] = data.messages.map((message) => ({
          id: message.id,
          internalDate: message.internalDate,
          isSent: message.labelIds.includes('SENT'),
        }));
        const parsedSentAt = Date.parse(String(sent.date ?? ''));
        const previous = await readFollowup(
          storage,
          context.userId,
          trackingId(threadId, id)
        );
        const next = stageFollowup({
          previous,
          sent: {
            id,
            threadId,
            recipient: String(sent.to ?? ''),
            subject: String(sent.subject ?? ''),
            sentAt: Number.isFinite(parsedSentAt) ? parsedSentAt : now,
          },
          messages,
          now,
          followUpAfterMs: days * 86_400_000 || DEFAULT_FOLLOWUP_AFTER_MS,
        });

        await saveFollowup(storage, context.userId, next);
        records.push(next);
      } catch (error) {
        errors.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const reminders: {
      id: string;
      trackingId: string;
      subject: string;
      recipient: string;
      dueAt: number;
      reminderCount: number;
    }[] = [];

    if (remind) {
      for (const record of records) {
        const reminder = await recordReminder({
          db: context.db,
          storage,
          userId: context.userId,
          record,
          now,
        });

        if (reminder) {
          reminders.push({
            id: reminder.id,
            trackingId: reminder.record.id,
            subject: reminder.record.subject,
            recipient: reminder.record.recipient,
            dueAt: reminder.record.dueAt,
            reminderCount: reminder.record.reminderCount,
          });
        }
      }
    }

    const all = await listFollowups(storage, context.userId);
    const count = (status: FollowupRecord['status']) =>
      all.filter((entry) => entry.status === status).length;

    return {
      action,
      checked: records.length,
      waiting: count('waiting'),
      replied: count('replied'),
      overdue: count('overdue'),
      dismissed: count('dismissed'),
      failed: errors.length,
      errors,
      followups: all.map((entry) => ({
        id: entry.id,
        threadId: entry.threadId,
        subject: entry.subject,
        recipient: entry.recipient,
        dueAt: entry.dueAt,
        status: entry.status,
        reminderCount: entry.reminderCount,
        lastReminderAt: entry.lastReminderAt,
      })),
      reminders,
    };
  },
});

export const mailAssistantImplementation: PluginImplementation = {
  hooks: {
    onStart() {
      console.log('[plugin:orbit.builtin.mail-assistant] mail assistant started');
    },
    onStop() {
      console.log('[plugin:orbit.builtin.mail-assistant] mail assistant stopped');
    },
    onError() {
      console.warn('[plugin:orbit.builtin.mail-assistant] mail assistant reported an error');
    },
  },
  async activate(sdk) {
    await registerPluginTools(sdk, [inboxTriageTool, followupTrackerTool]);
  },
};

export const MAIL_ASSISTANT_TOOL_NAMES = ['inbox_triage', 'followup_tracker'] as const;
