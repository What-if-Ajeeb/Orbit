import type { SQLiteDatabase } from 'expo-sqlite';

export const EVENT_RETENTION_SETTING_KEY = 'event_retention_days';
export const DEFAULT_EVENT_RETENTION_DAYS = 30;
/** 0 means keep activity events until the user clears them manually. */
export const EVENT_RETENTION_OPTIONS = [7, 30, 90, 365, 0] as const;

export type EventRetentionDays = (typeof EVENT_RETENTION_OPTIONS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

export function isEventRetentionDays(value: unknown): value is EventRetentionDays {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (EVENT_RETENTION_OPTIONS as readonly number[]).includes(value)
  );
}

export function eventRetentionLabel(days: EventRetentionDays): string {
  if (days === 0) {
    return 'Keep forever';
  }

  return `${days} days`;
}

/** Reads one account's event retention setting, defaulting to 30 days. */
export async function getEventRetentionDays(
  db: SQLiteDatabase,
  userId: number
): Promise<EventRetentionDays> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_settings WHERE user_id = ? AND key = ?',
    userId,
    EVENT_RETENTION_SETTING_KEY
  );

  if (!row) {
    return DEFAULT_EVENT_RETENTION_DAYS;
  }

  const parsed = Number(row.value);
  return isEventRetentionDays(parsed) ? parsed : DEFAULT_EVENT_RETENTION_DAYS;
}

/** Stores one account's event retention setting. */
export async function setEventRetentionDays(
  db: SQLiteDatabase,
  userId: number,
  days: EventRetentionDays,
  now = Date.now()
): Promise<EventRetentionDays> {
  if (!isEventRetentionDays(days)) {
    throw new Error('Unsupported activity retention period.');
  }

  await db.runAsync(
    `INSERT INTO app_settings (user_id, key, value, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at`,
    userId,
    EVENT_RETENTION_SETTING_KEY,
    String(days),
    now
  );

  return days;
}

/** Deletes one account's events older than its configured retention window. */
export async function applyEventRetentionForUser(
  db: SQLiteDatabase,
  userId: number,
  days?: EventRetentionDays,
  now = Date.now()
): Promise<number> {
  const retentionDays = days ?? (await getEventRetentionDays(db, userId));

  if (retentionDays === 0) {
    return 0;
  }

  const cutoff = now - retentionDays * DAY_MS;
  const result = await db.runAsync(
    'DELETE FROM events WHERE user_id = ? AND created_at < ?',
    userId,
    cutoff
  );

  return result.changes;
}

/**
 * Applies every account's configured retention window. Accounts without a
 * stored preference keep the default policy; setting 0 opts out.
 */
export async function runRetentionCleanup(
  db: SQLiteDatabase,
  now = Date.now()
): Promise<number> {
  const rows = await db.getAllAsync<{ key: string; value: string; user_id: number }>(
    'SELECT user_id, key, value FROM app_settings WHERE key = ?',
    EVENT_RETENTION_SETTING_KEY
  );
  const configured = new Map<number, EventRetentionDays>();

  for (const row of rows) {
    const days = Number(row.value);
    configured.set(row.user_id, isEventRetentionDays(days) ? days : DEFAULT_EVENT_RETENTION_DAYS);
  }

  const users = await db.getAllAsync<{ id: number }>('SELECT id FROM users');
  let removed = 0;

  for (const user of users) {
    const days = configured.get(user.id) ?? DEFAULT_EVENT_RETENTION_DAYS;

    if (days === 0) {
      continue;
    }

    const cutoff = now - days * DAY_MS;
    const result = await db.runAsync(
      'DELETE FROM events WHERE user_id = ? AND created_at < ?',
      user.id,
      cutoff
    );
    removed += result.changes;
  }

  return removed;
}
