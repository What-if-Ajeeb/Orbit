import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';
import type { PluginKeyValueStorage } from '@/engine/plugins/storage';

import {
  dueReminder,
  type FollowupRecord,
} from './followupTrackerState';

export const FOLLOWUP_PLUGIN_ID = 'orbit.builtin.mail-assistant';

export async function readFollowup(
  storage: PluginKeyValueStorage,
  id: string
): Promise<FollowupRecord | null> {
  return (await storage.get(FOLLOWUP_PLUGIN_ID, id)) as FollowupRecord | null;
}

export async function listFollowups(
  storage: PluginKeyValueStorage
): Promise<FollowupRecord[]> {
  const keys = await storage.list(FOLLOWUP_PLUGIN_ID);
  const records = await Promise.all(
    keys
      .filter((entry) => entry.key.startsWith('followup:'))
      .map((entry) => readFollowup(storage, entry.key))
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
  record,
  now,
  intervalMs,
}: {
  db: SQLiteDatabase;
  storage: PluginKeyValueStorage;
  record: FollowupRecord;
  now: number;
  intervalMs?: number;
}): Promise<{ id: string; record: FollowupRecord } | null> {
  return runInTransaction(db, async () => {
    const current = (await readFollowup(storage, record.id)) ?? record;
    const reminder = dueReminder(current, now, intervalMs);

    if (!reminder) {
      return null;
    }

    await storage.set(FOLLOWUP_PLUGIN_ID, reminder.record.id, reminder.record);
    return reminder;
  });
}
