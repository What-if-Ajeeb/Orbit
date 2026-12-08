import { agentToolRegistry, toolFail } from '@/engine/ai/tool-registry';
import type { AgentTool } from '@/engine/ai/tool-registry';
import type { JsonSchema } from '@/engine/ai/types';

import {
  driveRead,
  driveSearch,
  driveTrash,
  gmailDraft,
  gmailRead,
  gmailSearch,
  gmailSend,
  slackListChannels,
} from '@/platform/connections/api';
import { ConnectionError, type ConnectionId } from '@/platform/connections/types';

export type ConnectionToolAction = 'read' | 'write';

export type ConnectionToolMeta = {
  name: string;
  label: string;
  connectionId: ConnectionId;
  action: ConnectionToolAction;
  description: string;
};

const TOOL_META: ConnectionToolMeta[] = [
  {
    name: 'google_gmail_search',
    label: 'Search Gmail',
    connectionId: 'gmail',
    action: 'read',
    description: 'Find messages in the connected Gmail account.',
  },
  {
    name: 'google_gmail_read',
    label: 'Read Gmail message',
    connectionId: 'gmail',
    action: 'read',
    description: 'Read the subject, sender and plain text body of one Gmail message.',
  },
  {
    name: 'google_gmail_draft',
    label: 'Create Gmail draft',
    connectionId: 'gmail',
    action: 'write',
    description: 'Create a draft in the connected Gmail account. Requires approval.',
  },
  {
    name: 'google_gmail_send',
    label: 'Send Gmail message',
    connectionId: 'gmail',
    action: 'write',
    description: 'Send an email from the connected Gmail account. Requires approval.',
  },
  {
    name: 'google_drive_search',
    label: 'Search Drive files',
    connectionId: 'google_drive',
    action: 'read',
    description: 'Find files in the connected Google Drive.',
  },
  {
    name: 'google_drive_read',
    label: 'Read Drive file',
    connectionId: 'google_drive',
    action: 'read',
    description: 'Read metadata and, for text files, the contents of one Drive file.',
  },
  {
    name: 'google_drive_trash',
    label: 'Trash Drive file',
    connectionId: 'google_drive',
    action: 'write',
    description: 'Move a file to trash in the connected Google Drive. Requires approval.',
  },
  {
    name: 'slack_channels_list',
    label: 'List Slack channels',
    connectionId: 'slack',
    action: 'read',
    description: 'List public channels in the connected Slack workspace. Requires approval.',
  },
];

export const CONNECTION_TOOLS: ConnectionToolMeta[] = TOOL_META.map((tool) => ({ ...tool }));
export const CONNECTION_TOOL_NAMES: string[] = TOOL_META.map((tool) => tool.name);

function schema(properties: Record<string, unknown>, required: string[] = []): JsonSchema {
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  };
}

const STRING = { type: 'string' };
const LIMITED_STRING = { type: 'string', maxLength: 200 };
const LONG_STRING = { type: 'string', maxLength: 10_000 };

function defineTool(
  meta: ConnectionToolMeta,
  parameters: JsonSchema,
  run: (
    userId: number,
    args: Record<string, unknown>,
    signal?: AbortSignal | null
  ) => Promise<Record<string, unknown>>
): AgentTool {
  return {
    definition: {
      name: meta.name,
      description: meta.description,
      parameters,
    },
    meta: {
      source: 'connection',
      pluginId: `connection.${meta.connectionId}`,
      permissions: [`connection.${meta.connectionId}.${meta.action}`],
    },
    execute: async (context, args) => {
      if (context.signal?.aborted) {
        return { content: toolFail('Request cancelled.'), trace: '' };
      }

      try {
        const result = await run(context.userId, args, context.signal);

        if (context.signal?.aborted) {
          return { content: toolFail('Request cancelled.'), trace: '' };
        }

        return {
          content: JSON.stringify(result),
          trace: `${meta.label} · ${meta.connectionId}`,
        };
      } catch (error) {
        const message =
          error instanceof ConnectionError
            ? error.message
            : 'The connected service could not complete this request.';

        return {
          content: toolFail(message),
          trace: `${meta.label} failed`,
        };
      }
    },
  };
}

const CONNECTION_AGENT_TOOLS: AgentTool[] = [
  defineTool(
    TOOL_META[0],
    schema({
      query: STRING,
      limit: { type: 'number', minimum: 1, maximum: 25 },
      pageToken: STRING,
    }),
    gmailSearch
  ),
  defineTool(TOOL_META[1], schema({ messageId: LIMITED_STRING }, ['messageId']), gmailRead),
  defineTool(
    TOOL_META[2],
    schema({ to: STRING, subject: LIMITED_STRING, body: LONG_STRING }, ['to', 'subject', 'body']),
    gmailDraft
  ),
  defineTool(
    TOOL_META[3],
    schema({ to: STRING, subject: LIMITED_STRING, body: LONG_STRING }, ['to', 'subject', 'body']),
    gmailSend
  ),
  defineTool(
    TOOL_META[4],
    schema({
      query: STRING,
      limit: { type: 'number', minimum: 1, maximum: 25 },
      pageToken: STRING,
    }),
    driveSearch
  ),
  defineTool(TOOL_META[5], schema({ fileId: LIMITED_STRING }, ['fileId']), driveRead),
  defineTool(TOOL_META[6], schema({ fileId: LIMITED_STRING }, ['fileId']), driveTrash),
  defineTool(
    TOOL_META[7],
    schema({ limit: { type: 'number', minimum: 1, maximum: 100 }, cursor: STRING }),
    slackListChannels
  ),
];

for (const tool of CONNECTION_AGENT_TOOLS) {
  agentToolRegistry.register(tool, { replace: true });
}
