import { afterEach, describe, expect, it, vi } from 'vitest';

import { BackupError } from '@/platform/backup/backup-errors';
import {
  buildBackupPayload,
  createEncryptedBackup,
  decodeImportedBackup,
  formatBackupSummary,
  restoreBackupPayload,
} from '@/platform/backup/backup-service';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

vi.mock('expo-crypto', () => ({
  randomUUID: () => 'uuid-test',
}));

vi.mock('expo-document-picker', () => ({
  getDocumentAsync: vi.fn(),
}));

vi.mock('expo-file-system', () => ({
  File: class MockFile {
    constructor(readonly uri: string) {}
    async text() {
      return '{}';
    }
  },
}));


let db: TestDatabase | null = null;

afterEach(() => {
  db?.close();
  db = null;
});

async function setup(): Promise<TestDatabase> {
  db = openTestDatabase();
  await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (1, 'A', 'a@example.com', 'h', 's', 1), (2, 'B', 'b@example.com', 'h', 's', 1)`
  );
  return db;
}

async function seedAccount(target: TestDatabase): Promise<void> {
  const conversation = await target.runAsync(
    `INSERT INTO conversations (user_id, title, agent_id, created_at, updated_at)
     VALUES (1, 'Trip plan', 'master', 100, 200)`
  );
  const conversationId = conversation.lastInsertRowId;
  await target.runAsync(
    `INSERT INTO messages (user_id, conversation_id, role, content, created_at)
     VALUES (1, ?, 'user', 'Plan a trip to Goa', 110)`,
    conversationId
  );
  await target.runAsync(
    `INSERT INTO messages (user_id, conversation_id, role, content, created_at)
     VALUES (1, ?, 'assistant', 'Book the beach stay', 120)`,
    conversationId
  );
  await target.runAsync(
    `INSERT INTO tasks (user_id, title, notes, due_at, priority, status, created_at, updated_at)
     VALUES (1, 'Pack bags', 'Sunscreen', 300, 'high', 'open', 130, 130)`
  );
  await target.runAsync(
    `INSERT INTO agent_memory (id, user_id, agent_id, key, value, created_at, updated_at)
     VALUES ('mem-1', 1, 'master', 'travel', 'likes beaches', 140, 140)`
  );
  await target.runAsync(
    `INSERT INTO calendar_events (id, user_id, title, start_at, end_at, timezone, source, created_at, updated_at)
     VALUES ('cal-1', 1, 'Goa trip', 1000, 2000, 'Asia/Kolkata', 'orbit', 150, 150)`
  );
  // Other account data must never leak into or be removed by this restore.
  await target.runAsync(
    `INSERT INTO tasks (user_id, title, created_at, updated_at)
     VALUES (2, 'Other account task', 130, 130)`
  );
}

describe('encrypted account backup service', () => {
  it('exports account data and restores it with remapped IDs and working FTS', async () => {
    const target = await setup();
    await seedAccount(target);

    const payload = await buildBackupPayload(target, 1, 500);
    expect(payload.data.conversations).toHaveLength(1);
    expect(payload.data.messages).toHaveLength(2);
    expect(payload.data.tasks).toHaveLength(1);
    expect(payload.data.memories).toHaveLength(1);
    expect(payload.data.calendarEvents).toHaveLength(1);

    const prepared = await createEncryptedBackup(
      target,
      1,
      'correct horse battery',
      async (plaintext) => `wrapped:${plaintext}`,
      600
    );
    expect(prepared.fileName).toBe('orbit-backup-19700101T000000Z.orbitbackup');
    expect(prepared.content.startsWith('wrapped:')).toBe(true);

    const decoded = await decodeImportedBackup(
      prepared.content,
      'correct horse battery',
      async (text) => text.replace(/^wrapped:/, '')
    );
    expect(formatBackupSummary(decoded.summary)).toBe(
      '1 conversation, 2 messages, 1 task, 1 memory, 1 calendar event'
    );

    // Change current data so restore has to replace it.
    await target.runAsync('DELETE FROM messages WHERE user_id = 1');
    await target.runAsync('DELETE FROM conversations WHERE user_id = 1');
    await target.runAsync('DELETE FROM tasks WHERE user_id = 1');
    await target.runAsync('DELETE FROM agent_memory WHERE user_id = 1');
    await target.runAsync('DELETE FROM calendar_events WHERE user_id = 1');

    const restored = await restoreBackupPayload(target, 1, decoded.payload);
    expect(restored.messages).toBe(2);
    expect(restored.conversations).toBe(1);

    const conversations = await target.getAllAsync<{ id: number; message_count: number }>(
      'SELECT id, message_count FROM conversations WHERE user_id = 1'
    );
    expect(conversations).toHaveLength(1);
    expect(conversations[0]!.message_count).toBe(2);

    const hits = await target.getAllAsync<{ content: string }>(
      `SELECT content FROM messages_fts WHERE messages_fts MATCH 'Goa'`
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]!.content).toContain('Plan a trip to Goa');

    const otherTasks = await target.getAllAsync<{ title: string }>(
      'SELECT title FROM tasks WHERE user_id = 2'
    );
    expect(otherTasks).toEqual([{ title: 'Other account task' }]);

    const memories = await target.getAllAsync<{ id: string }>(
      'SELECT id FROM agent_memory WHERE user_id = 1'
    );
    expect(memories[0]!.id).toMatch(/^mem_/);
    const calendar = await target.getAllAsync<{ id: string }>(
      'SELECT id FROM calendar_events WHERE user_id = 1'
    );
    expect(calendar[0]!.id).toMatch(/^cal_/);
  });

  it('rejects malformed payloads before touching the database', async () => {
    const target = await setup();
    await seedAccount(target);

    await expect(
      decodeImportedBackup('bad', 'password', async () => '{"format":"other"}')
    ).rejects.toMatchObject({ code: 'invalid-payload' });

    await expect(
      decodeImportedBackup('bad', 'password', async () => 'not json')
    ).rejects.toMatchObject({ code: 'invalid-payload' });

    await expect(
      restoreBackupPayload(target, 1, { format: 'orbit-backup' } as never)
    ).rejects.toBeInstanceOf(BackupError);

    const tasks = await target.getAllAsync<{ title: string }>(
      'SELECT title FROM tasks WHERE user_id = 1'
    );
    expect(tasks).toEqual([{ title: 'Pack bags' }]);
  });
});
