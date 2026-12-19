import { ConnectionError, type ConnectionId } from '@/platform/connections/types';
import { googleApiFetch, googleApiJson, redactConnectionText } from '@/platform/connections/google';
import {
  base64UrlToUtf8 as decodeBase64Url,
  utf8ToBase64Url as encodeBase64Url,
  withBodyTimeout,
} from '@/platform/connections/shared';
import { slackApiJson } from '@/platform/connections/slack';

export { base64UrlToUtf8, utf8ToBase64Url } from '@/platform/connections/shared';

const MAX_TEXT_CHARS = 20_000;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function requireString(value: unknown, field: string, max = 500): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ConnectionError('api', `${field} is required.`);
  }

  const clean = value.trim();

  if (clean.length > max) {
    throw new ConnectionError('api', `${field} is too long.`);
  }

  if (/[\r\n]/.test(clean)) {
    throw new ConnectionError('api', `${field} cannot contain line breaks.`);
  }

  return clean;
}

function optionalString(value: unknown, max = 2_000): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;
}

function query(params: Record<string, string | number | undefined>): string {
  const pairs = Object.entries(params)
    .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);

  return pairs.length > 0 ? `?${pairs.join('&')}` : '';
}

function clampText(value: string): string {
  const clean = redactConnectionText(value);
  return clean.length > MAX_TEXT_CHARS ? `${clean.slice(0, MAX_TEXT_CHARS)}\n[truncated]` : clean;
}

function encodeMimeMessage(to: string, subject: string, body: string): string {
  return encodeBase64Url(
    `To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}`
  );
}

function headerValue(headers: unknown, name: string): string {
  if (!Array.isArray(headers)) {
    return '';
  }

  const found = headers.find((item) => {
    const record = asRecord(item);
    return record?.name?.toString().toLowerCase() === name.toLowerCase();
  });
  const record = asRecord(found);
  return typeof record?.value === 'string' ? record.value : '';
}

function findPlainBody(payload: unknown): string {
  const record = asRecord(payload);

  if (!record) {
    return '';
  }

  const body = asRecord(record.body);
  const mimeType = typeof record.mimeType === 'string' ? record.mimeType : '';

  if (typeof body?.data === 'string' && (mimeType === 'text/plain' || mimeType === '')) {
    try {
      return decodeBase64Url(body.data);
    } catch {
      return '';
    }
  }

  if (Array.isArray(record.parts)) {
    for (const part of record.parts) {
      const text = findPlainBody(part);

      if (text) {
        return text;
      }
    }
  }

  return '';
}

export async function gmailSearch(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const queryText = optionalString(args.query, 300) ?? 'in:anywhere';
  const maxResults = Math.min(Math.max(Number(args.limit) || 10, 1), 25);
  const pageToken = optionalString(args.pageToken, 200);
  const data = await googleApiJson<JsonRecord>(
    userId,
    'gmail',
    `https://gmail.googleapis.com/gmail/v1/users/me/messages${query({
      q: queryText,
      maxResults,
      pageToken,
    })}`,
    {},
    signal
  );
  const messages = Array.isArray(data.messages) ? data.messages : [];

  return {
    ok: true,
    count: messages.length,
    messages: messages.slice(0, maxResults).map((item) => {
      const record = asRecord(item);
      return { id: typeof record?.id === 'string' ? record.id : '' };
    }),
    resultSizeEstimate: data.resultSizeEstimate ?? 0,
    nextPageToken: typeof data.nextPageToken === 'string' ? data.nextPageToken : null,
  };
}

export type GmailMessageMeta = {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  internalDate: number | null;
  labelIds: string[];
};

/**
 * Metadata-only message read used by monitoring. It never requests or returns
 * the message body, and the token stays inside the connections module.
 */
export async function gmailMessageMeta(
  userId: number,
  messageId: string,
  signal?: AbortSignal | null
): Promise<GmailMessageMeta> {
  const id = requireString(messageId, 'messageId', 200).replace(/[^\w-]/g, '');
  const data = await googleApiJson<JsonRecord>(
    userId,
    'gmail',
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
      id
    )}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`,
    {},
    signal
  );
  const payload = asRecord(data.payload);
  const headers = payload?.headers;
  const internal = Number(data.internalDate);

  return {
    id: typeof data.id === 'string' ? data.id : id,
    threadId: typeof data.threadId === 'string' ? data.threadId : id,
    subject: headerValue(headers, 'subject'),
    from: headerValue(headers, 'from'),
    to: headerValue(headers, 'to'),
    date: headerValue(headers, 'date'),
    internalDate: Number.isFinite(internal) && internal > 0 ? internal : null,
    labelIds: Array.isArray(data.labelIds)
      ? data.labelIds.filter((label): label is string => typeof label === 'string').slice(0, 20)
      : [],
  };
}

export type GmailThread = {
  id: string;
  messages: GmailMessageMeta[];
};

/** Metadata-only thread read: enough to tell who replied, never the body. */
export async function gmailThreadRead(
  userId: number,
  threadId: string,
  signal?: AbortSignal | null
): Promise<GmailThread> {
  const id = requireString(threadId, 'threadId', 200).replace(/[^\w-]/g, '');
  const data = await googleApiJson<JsonRecord>(
    userId,
    'gmail',
    `https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(
      id
    )}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`,
    {},
    signal
  );
  const messages = Array.isArray(data.messages) ? data.messages.slice(0, 50) : [];

  return {
    id: typeof data.id === 'string' ? data.id : id,
    messages: messages.map((item) => {
      const record = asRecord(item);
      const payload = asRecord(record?.payload);
      const headers = payload?.headers;
      const internal = Number(record?.internalDate);

      return {
        id: typeof record?.id === 'string' ? record.id : '',
        threadId: typeof record?.threadId === 'string' ? record.threadId : id,
        subject: headerValue(headers, 'subject'),
        from: headerValue(headers, 'from'),
        to: headerValue(headers, 'to'),
        date: headerValue(headers, 'date'),
        internalDate: Number.isFinite(internal) && internal > 0 ? internal : null,
        labelIds: Array.isArray(record?.labelIds)
          ? record.labelIds
              .filter((label): label is string => typeof label === 'string')
              .slice(0, 20)
          : [],
      };
    }),
  };
}

export async function gmailRead(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const messageId = requireString(args.messageId, 'messageId', 200).replace(/[^\w-]/g, '');
  const data = await googleApiJson<JsonRecord>(
    userId,
    'gmail',
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`,
    {},
    signal
  );
  const payload = asRecord(data.payload);
  const headers = payload?.headers;
  const body = clampText(findPlainBody(payload) || (typeof data.snippet === 'string' ? data.snippet : ''));

  return {
    ok: true,
    id: data.id,
    threadId: data.threadId,
    subject: headerValue(headers, 'subject'),
    from: headerValue(headers, 'from'),
    to: headerValue(headers, 'to'),
    date: headerValue(headers, 'date'),
    body,
  };
}

export async function gmailDraft(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const to = requireString(args.to, 'to', 320);
  const subject = requireString(args.subject, 'subject', 200);
  const body = requireString(args.body, 'body', 10_000);
  const data = await googleApiJson<JsonRecord>(
    userId,
    'gmail',
    'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
    {
      method: 'POST',
      body: JSON.stringify({
        message: { raw: encodeMimeMessage(to, subject, body) },
      }),
    },
    signal
  );

  return { ok: true, id: data.id, messageId: asRecord(data.message)?.id ?? null };
}

export async function gmailSend(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const to = requireString(args.to, 'to', 320);
  const subject = requireString(args.subject, 'subject', 200);
  const body = requireString(args.body, 'body', 10_000);
  const data = await googleApiJson<JsonRecord>(
    userId,
    'gmail',
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      body: JSON.stringify({ raw: encodeMimeMessage(to, subject, body) }),
    },
    signal
  );

  return { ok: true, id: data.id, threadId: data.threadId };
}

export async function driveSearch(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const pageSize = Math.min(Math.max(Number(args.limit) || 10, 1), 25);
  const q = optionalString(args.query, 300) ?? 'trashed = false';
  const data = await googleApiJson<JsonRecord>(
    userId,
    'google_drive',
    `https://www.googleapis.com/drive/v3/files${query({
      q,
      pageSize,
      pageToken: optionalString(args.pageToken, 200),
      fields: 'files(id,name,mimeType,modifiedTime,size),nextPageToken',
    })}`,
    {},
    signal
  );
  const files = Array.isArray(data.files) ? data.files : [];

  return {
    ok: true,
    count: files.length,
    files,
    nextPageToken: data.nextPageToken ?? null,
  };
}

export async function driveRead(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const fileId = requireString(args.fileId, 'fileId', 200).replace(/[^\w-]/g, '');
  const meta = await googleApiJson<JsonRecord>(
    userId,
    'google_drive',
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size`,
    {},
    signal
  );
  const mimeType = typeof meta.mimeType === 'string' ? meta.mimeType : '';
  const isText = mimeType.startsWith('text/') || mimeType === 'application/json';

  if (!isText) {
    return {
      ok: true,
      file: meta,
      text: null,
      note: 'This file is not plain text; only its metadata is shown.',
    };
  }

  const bytes = typeof meta.size === 'number' && Number.isFinite(meta.size) ? meta.size : 0;

  if (bytes > MAX_TEXT_CHARS * 4) {
    return {
      ok: true,
      file: meta,
      text: null,
      note: 'This file is too large to read. Only its metadata is shown.',
    };
  }

  const response = await googleApiFetch(
    userId,
    'google_drive',
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {},
    signal
  );
  const raw = await withBodyTimeout(
    response.text(),
    'Google did not respond in time. Try again.'
  );

  return { ok: true, file: meta, text: clampText(raw) };
}

export async function driveTrash(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const fileId = requireString(args.fileId, 'fileId', 200).replace(/[^\w-]/g, '');
  const data = await googleApiJson<JsonRecord>(
    userId,
    'google_drive',
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/trash`,
    { method: 'POST', body: JSON.stringify({}) },
    signal
  );

  return { ok: true, id: data.id, name: data.name, trashed: data.trashed };
}

export async function slackListChannels(
  userId: number,
  args: Record<string, unknown>,
  signal?: AbortSignal | null
): Promise<JsonRecord> {
  const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100);
  const cursor = optionalString(args.cursor, 200);
  const data = await slackApiJson<JsonRecord>(
    userId,
    `https://slack.com/api/conversations.list${query({
      types: 'public_channel',
      exclude_archived: 'true',
      limit,
      cursor,
    })}`,
    {},
    signal
  );
  const channels = Array.isArray(data.channels) ? data.channels : [];
  const metadata = asRecord(data.response_metadata);

  return {
    ok: true,
    count: channels.length,
    channels: channels.slice(0, limit).map((item) => {
      const record = asRecord(item);
      return {
        id: typeof record?.id === 'string' ? record.id : '',
        name: typeof record?.name === 'string' ? record.name : '',
        isArchived: record?.is_archived === true,
      };
    }),
    nextCursor: typeof metadata?.next_cursor === 'string' && metadata.next_cursor
      ? metadata.next_cursor
      : null,
  };
}

export function listConnectionActions(id: ConnectionId): string[] {
  switch (id) {
    case 'gmail':
      return ['Search mail', 'Read a message', 'Create a draft', 'Send mail'];
    case 'google_drive':
      return ['Search files', 'Read text files', 'Move a file to trash'];
    case 'slack':
      return ['List public channels'];
  }
}
