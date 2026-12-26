import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';
import type { PluginKeyValueStorage } from '@/engine/plugins/storage';

import {
  dueReminder,
  type FollowupRecord,
} from './followupTrackerState';

export const FOLLOWUP_PLUGIN_ID = 'orbit.builtin.mail-assistant';

function scopedKey(userId: number, id: string): string {
  return `u${userId}:${id}`;
}

function userPrefix(userId: number): string {
  return `u${userId}:followup:`;
}

export async function readFollowup(
  storage: PluginKeyValueStorage,
  userId: number,
  id: string
): Promise<FollowupRecord | null> {
  return (await storage.get(FOLLOWUP_PLUGIN_ID, scopedKey(userId, id))) as FollowupRecord | null;
}

export async function saveFollowup(
  storage: PluginKeyValueStorage,
  userId: number,
  record: FollowupRecord
): Promise<void> {
  await storage.set(FOLLOWUP_PLUGIN_ID, scopedKey(userId, record.id), record);
}

export async function listFollowups(
  storage: PluginKeyValueStorage,
  userId: number
): Promise<FollowupRecord[]> {
  const keys = await storage.list(FOLLOWUP_PLUGIN_ID);
  const prefix = userPrefix(userId);
  const records = await Promise.all(
    keys
      .filter((entry) => entry.key.startsWith(prefix))
      .map((entry) => storage.get(FOLLOWUP_PLUGIN_ID, entry.key))
  );

  return records.filter((record): record is FollowupRecord => record !== null);
}

/**
 * Serializes read -> decide -> persist so two concurrent checks can never mint
 * the same reminder cycle.
 */
export async function recordReminder({
  db,
  storage,
  userId,
  record,
  now,
  intervalMs,
}: {
  db: SQLiteDatabase;
  storage: PluginKeyValueStorage;
  userId: number;
  record: FollowupRecord;
  now: number;
  intervalMs?: number;
}): Promise<{ id: string; record: FollowupRecord } | null> {
  return runInTransaction(db, async () => {
    const current = (await readFollowup(storage, userId, record.id)) ?? record;
    const reminder = dueReminder(current, now, intervalMs);

    if (!reminder) {
      return null;
    }

    await saveFollowup(storage, userId, reminder.record);
    return reminder;
  });
}
