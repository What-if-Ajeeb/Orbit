import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  BACKUP_PAYLOAD_FORMAT,
  BACKUP_PAYLOAD_VERSION,
  summarizeBackupPayload,
  validateBackupPayload,
  type BackupCalendarEvent,
  type BackupConversation,
  type BackupMemory,
  type BackupMessage,
  type BackupPayload,
  type BackupSummary,
  type BackupTask,
} from '@/platform/backup/backup-payload';
import { BackupError } from '@/platform/backup/backup-errors';
import { runInTransaction } from '@/platform/database/db-transaction';

export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024;
const BACKUP_MIME_TYPE = 'application/octet-stream';
const BACKUP_FILE_EXTENSION = 'orbitbackup';

type ConversationRow = {
  id: number;
  title: string;
  agent_id: string | null;
  created_at: number;
  updated_at: number;
};

type MessageRow = {
  conversation_id: number | null;
  role: string;
  content: string;
  meta: string | null;
  created_at: number;
  turn_key: string | null;
};

type TaskRow = {
  title: string;
  notes: string | null;
  due_at: number | null;
  remind_at: number | null;
  priority: string;
  status: string;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
};

type MemoryRow = {
  id: string;
  agent_id: string;
  project_key: string;
  project_id: string | null;
  scope: string;
  key: string;
  value: string;
  source: string;
  confidence: number;
  version: number;
  expires_at: number | null;
  created_at: number;
  updated_at: number;
};

type CalendarRow = {
  id: string;
  title: string;
  notes: string | null;
  location: string | null;
  start_at: number;
  end_at: number;
  all_day: number;
  timezone: string;
  remind_minutes: number | null;
  rrule: string | null;
  source: string;
  external_uid: string | null;
  created_at: number;
  updated_at: number;
};

export type PreparedBackup = {
  fileName: string;
  content: string;
  summary: BackupSummary;
};

/** Reads the account's chats, tasks, memories and calendar into a snapshot. */
export async function buildBackupPayload(
  db: SQLiteDatabase,
  userId: number,
  now = Date.now()
): Promise<BackupPayload> {
  const [conversationRows, messageRows, taskRows, memoryRows, calendarRows] =
    await Promise.all([
      db.getAllAsync<ConversationRow>(
        `SELECT id, title, agent_id, created_at, updated_at
         FROM conversations WHERE user_id = ? ORDER BY id`,
        userId
      ),
      db.getAllAsync<MessageRow>(
        `SELECT conversation_id, role, content, meta, created_at, turn_key
         FROM messages WHERE user_id = ? ORDER BY id`,
        userId
      ),
      db.getAllAsync<TaskRow>(
        `SELECT title, notes, due_at, remind_at, priority, status,
                created_at, updated_at, completed_at
         FROM tasks WHERE user_id = ? ORDER BY id`,
        userId
      ),
      db.getAllAsync<MemoryRow>(
        `SELECT id, agent_id, project_key, project_id, scope, key, value,
                source, confidence, version, expires_at, created_at, updated_at
         FROM agent_memory WHERE user_id = ? ORDER BY created_at, id`,
        userId
      ),
      db.getAllAsync<CalendarRow>(
        `SELECT id, title, notes, location, start_at, end_at, all_day,
                timezone, remind_minutes, rrule, source, external_uid,
                created_at, updated_at
         FROM calendar_events WHERE user_id = ? ORDER BY start_at, id`,
        userId
      ),
    ]);

  const conversations: BackupConversation[] = conversationRows.map((row) => ({
    id: row.id,
    title: row.title,
    agentId: row.agent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const messages: BackupMessage[] = messageRows.map((row) => ({
    conversationId: row.conversation_id,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: row.content,
    meta: row.meta,
    createdAt: row.created_at,
    turnKey: row.turn_key,
  }));

  const tasks: BackupTask[] = taskRows.map((row) => ({
    title: row.title,
    notes: row.notes,
    dueAt: row.due_at,
    remindAt: row.remind_at,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  }));

  const memories: BackupMemory[] = memoryRows.map((row) => ({
    id: row.id,
    agentId: row.agent_id,
    projectKey: row.project_key,
    projectId: row.project_id,
    scope: row.scope,
    key: row.key,
    value: row.value,
    source: row.source,
    confidence: row.confidence,
    version: row.version,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const calendarEvents: BackupCalendarEvent[] = calendarRows.map((row) => ({
    id: row.id,
    title: row.title,
    notes: row.notes,
    location: row.location,
    startAt: row.start_at,
    endAt: row.end_at,
    allDay: row.all_day === 1,
    timezone: row.timezone,
    remindMinutes: row.remind_minutes,
    rrule: row.rrule,
    source: row.source,
    externalUid: row.external_uid,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return {
    format: BACKUP_PAYLOAD_FORMAT,
    version: BACKUP_PAYLOAD_VERSION,
    exportedAt: now,
    data: { conversations, messages, tasks, memories, calendarEvents },
  };
}

/**
 * Replaces the account's backed-up tables inside one transaction. Foreign keys
 * are handled by inserting fresh parent rows and remapping message links.
 */
export async function restoreBackupPayload(
  db: SQLiteDatabase,
  userId: number,
  payload: BackupPayload
): Promise<BackupSummary> {
  const validated = validateBackupPayload(payload);
  const data = validated.data;

  return runInTransaction(db, async () => {
    await db.runAsync('DELETE FROM messages WHERE user_id = ?', userId);
    await db.runAsync('DELETE FROM conversations WHERE user_id = ?', userId);
    await db.runAsync('DELETE FROM tasks WHERE user_id = ?', userId);
    await db.runAsync('DELETE FROM agent_memory WHERE user_id = ?', userId);
    await db.runAsync('DELETE FROM calendar_events WHERE user_id = ?', userId);

    const conversationIds = new Map<number, number>();
    let insertedMessages = 0;

    for (const conversation of data.conversations) {
      const result = await db.runAsync(
        `INSERT INTO conversations (user_id, title, agent_id, channel_id, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?)`,
        userId,
        conversation.title,
        conversation.agentId,
        conversation.createdAt,
        conversation.updatedAt
      );
      conversationIds.set(conversation.id, result.lastInsertRowId);
    }

    for (const message of data.messages) {
      const conversationId =
        message.conversationId === null
          ? null
          : conversationIds.get(message.conversationId) ?? null;

      if (message.conversationId !== null && conversationId === null) {
        continue;
      }

      await db.runAsync(
        `INSERT INTO messages (user_id, conversation_id, role, content, meta, created_at, turn_key)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        userId,
        conversationId,
        message.role,
        message.content,
        message.meta,
        message.createdAt,
        message.turnKey
      );
      insertedMessages += 1;
    }

    for (const task of data.tasks) {
      await db.runAsync(
        `INSERT INTO tasks (
           user_id, title, notes, due_at, remind_at, priority, status,
           notification_id, created_at, updated_at, completed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        userId,
        task.title,
        task.notes,
        task.dueAt,
        task.remindAt,
        task.priority,
        task.status,
        task.createdAt,
        task.updatedAt,
        task.completedAt
      );
    }

    for (const memory of data.memories) {
      await db.runAsync(
        `INSERT INTO agent_memory (
           id, user_id, agent_id, project_key, project_id, scope, key, value,
           source, confidence, version, expires_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        `mem_${Crypto.randomUUID()}`,
        userId,
        memory.agentId,
        memory.projectKey,
        memory.projectId,
        memory.scope,
        memory.key,
        memory.value,
        memory.source,
        memory.confidence,
        memory.version,
        memory.expiresAt,
        memory.createdAt,
        memory.updatedAt
      );
    }

    for (const event of data.calendarEvents) {
      await db.runAsync(
        `INSERT INTO calendar_events (
           id, user_id, title, notes, location, start_at, end_at, all_day,
           timezone, remind_minutes, notification_id, rrule, source,
           external_uid, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
        `cal_${Crypto.randomUUID()}`,
        userId,
        event.title,
        event.notes,
        event.location,
        event.startAt,
        event.endAt,
        event.allDay ? 1 : 0,
        event.timezone,
        event.remindMinutes,
        event.rrule,
        event.source,
        event.externalUid,
        event.createdAt,
        event.updatedAt
      );
    }

    return {
      exportedAt: validated.exportedAt,
      conversations: data.conversations.length,
      messages: insertedMessages,
      tasks: data.tasks.length,
      memories: data.memories.length,
      calendarEvents: data.calendarEvents.length,
    };
  });
}

export function backupFileName(now = Date.now()): string {
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
  return `orbit-backup-${stamp}.${BACKUP_FILE_EXTENSION}`;
}

/** Validates a user-facing summary line after decryption. */
export function formatBackupSummary(summary: BackupSummary): string {
  const parts = [
    `${summary.conversations} conversation${summary.conversations === 1 ? '' : 's'}`,
    `${summary.messages} message${summary.messages === 1 ? '' : 's'}`,
    `${summary.tasks} task${summary.tasks === 1 ? '' : 's'}`,
    `${summary.memories} memor${summary.memories === 1 ? 'y' : 'ies'}`,
    `${summary.calendarEvents} calendar event${summary.calendarEvents === 1 ? '' : 's'}`,
  ];
  return parts.join(', ');
}

export async function writeBackupFile(
  prepared: PreparedBackup
): Promise<{ uri: string; fileName: string; mimeType: string }> {
  const { Paths: FilePaths, Directory: FsDirectory, File: FsFile } = await import(
    'expo-file-system'
  );
  const directory = new FsDirectory(FilePaths.cache, 'backups');

  if (!directory.exists) {
    directory.create();
  }

  const file = new FsFile(directory, prepared.fileName);

  if (file.exists) {
    file.delete();
  }
  file.create();
  await file.write(prepared.content);

  return {
    uri: file.uri,
    fileName: prepared.fileName,
    mimeType: BACKUP_MIME_TYPE,
  };
}

/** Opens the system share sheet with the encrypted backup file. */
export async function shareBackupFile(file: {
  uri: string;
  fileName: string;
  mimeType: string;
}): Promise<void> {
  const { Share } = await import('react-native');
  let shareUri = file.uri;

  if (shareUri.startsWith('file://')) {
    try {
      const { getContentUriAsync } = await import('expo-file-system/legacy');
      shareUri = await getContentUriAsync(shareUri);
    } catch {
      // iOS and other platforms can share the file URI directly.
    }
  }

  const content = {
    url: shareUri,
    message: file.fileName,
    title: `Share ${file.fileName}`,
    type: file.mimeType,
  };

  await Share.share(content, { dialogTitle: `Share ${file.fileName}` });
}

/** Opens the document picker and returns the encrypted file text, or null. */
export async function pickBackupFile(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets?.length) {
    return null;
  }

  const asset = result.assets[0]!;

  if (typeof asset.size === 'number' && asset.size > MAX_BACKUP_FILE_BYTES) {
    throw new BackupError(
      'file-too-large',
      'This backup file is larger than 25 MB and cannot be imported.'
    );
  }

  const text = await new File(asset.uri).text();

  if (text.trim().length === 0) {
    throw new BackupError('empty-file', 'This backup file is empty.');
  }

  if (text.length > MAX_BACKUP_FILE_BYTES) {
    throw new BackupError(
      'file-too-large',
      'This backup file is larger than 25 MB and cannot be imported.'
    );
  }

  return text;
}

/** Exports the current account snapshot and prepares an encrypted file. */
export async function createEncryptedBackup(
  db: SQLiteDatabase,
  userId: number,
  password: string,
  encrypt: (plaintext: string, password: string, now: number) => Promise<string>,
  now = Date.now()
): Promise<PreparedBackup> {
  const payload = await buildBackupPayload(db, userId, now);
  const content = await encrypt(JSON.stringify(payload), password, now);
  return {
    fileName: backupFileName(now),
    content,
    summary: summarizeBackupPayload(payload),
  };
}

/** Decrypts and strictly validates an imported backup file. */
export async function decodeImportedBackup(
  text: string,
  password: string,
  decrypt: (text: string, password: string) => Promise<string>
): Promise<{ payload: BackupPayload; summary: BackupSummary }> {
  const plaintext = await decrypt(text, password);

  let parsed: unknown;

  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw new BackupError('invalid-payload', 'The decrypted backup data is corrupted.');
  }

  const payload = validateBackupPayload(parsed);
  return { payload, summary: summarizeBackupPayload(payload) };
}
