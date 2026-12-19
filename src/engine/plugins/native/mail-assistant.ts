import { seedPluginManifest } from '@/engine/plugins/manifest-seed';
import type {
  PluginImplementation,
  PluginManifest,
} from '@/engine/plugins/types';
import {
  nativeHostTool,
  nativeOutputSchema,
  objectSchema,
  readNumber,
  readString,
} from '@/engine/plugins/native/helpers';

import { rankInbox, type TriageMessage } from './mailTriage';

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
  permissions: ['ai.invoke'],
  capabilities: ['tools.ai'],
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
  activate(sdk) {
    void sdk.tools.register(inboxTriageTool);
  },
};

export const MAIL_ASSISTANT_TOOL_NAMES = ['inbox_triage'] as const;
