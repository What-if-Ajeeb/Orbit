import type { SQLiteDatabase } from 'expo-sqlite';

import { runRetentionCleanup } from '@/platform/database/retention';

export type DatabaseStats = {
  /** Total on-disk size of the database file. */
  sizeBytes: number;
  /** Reusable free pages currently inside the file. */
  freeBytes: number;
  userVersion: number;
  conversations: number;
  messages: number;
  events: number;
  tasks: number;
  memories: number;
  activeSessions: number;
};

export type DatabaseIntegrityResult = {
  ok: boolean;
  detail: string;
};

export type DatabaseCompactResult = {
  freedBytes: number;
};

async function readPragmaNumber(
  db: SQLiteDatabase,
  pragma: string,
  key: string
): Promise<number> {
  const row = await db.getFirstAsync<Record<string, unknown>>(pragma);
  const value = row ? Number(row[key]) : 0;
  return Number.isFinite(value) ? value : 0;
}

async function countRows(
  db: SQLiteDatabase,
  sql: string,
  ...params: (number | string)[]
): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(sql, ...params);
  return row?.count ?? 0;
}

/** Reads the database file size and per-account row counts for Settings. */
export async function getDatabaseStats(
  db: SQLiteDatabase,
  userId: number,
  now = Date.now()
): Promise<DatabaseStats> {
  const [pageCount, pageSize, freelistCount, userVersion, conversations, messages, events, tasks, memories, activeSessions] =
    await Promise.all([
      readPragmaNumber(db, 'PRAGMA page_count', 'page_count'),
      readPragmaNumber(db, 'PRAGMA page_size', 'page_size'),
      readPragmaNumber(db, 'PRAGMA freelist_count', 'freelist_count'),
      readPragmaNumber(db, 'PRAGMA user_version', 'user_version'),
      countRows(
        db,
        'SELECT COUNT(*) AS count FROM conversations WHERE user_id = ?',
        userId
      ),
      countRows(db, 'SELECT COUNT(*) AS count FROM messages WHERE user_id = ?', userId),
      countRows(db, 'SELECT COUNT(*) AS count FROM events WHERE user_id = ?', userId),
      countRows(db, 'SELECT COUNT(*) AS count FROM tasks WHERE user_id = ?', userId),
      countRows(
        db,
        'SELECT COUNT(*) AS count FROM agent_memory WHERE user_id = ?',
        userId
      ),
      countRows(
        db,
        'SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND expires_at > ?',
        userId,
        now
      ),
    ]);

  return {
    sizeBytes: pageCount * pageSize,
    freeBytes: freelistCount * pageSize,
    userVersion,
    conversations,
    messages,
    events,
    tasks,
    memories,
    activeSessions,
  };
}

/** Removes sessions that expired while the app was closed. */
export async function pruneExpiredSessions(
  db: SQLiteDatabase,
  now = Date.now()
): Promise<number> {
  const result = await db.runAsync('DELETE FROM sessions WHERE expires_at <= ?', now);
  return result.changes;
}

/** Trims raw event rows older than the given retention window. */
export async function pruneEventsOlderThan(
  db: SQLiteDatabase,
  retentionMs: number,
  now = Date.now()
): Promise<number> {
  const retention = Math.max(0, Math.trunc(retentionMs));
  const cutoff = now - retention;
  const result = await db.runAsync('DELETE FROM events WHERE created_at < ?', cutoff);
  return result.changes;
}

/** Clears one account's raw activity/telemetry events. */
export async function clearUserEvents(
  db: SQLiteDatabase,
  userId: number
): Promise<number> {
  const result = await db.runAsync('DELETE FROM events WHERE user_id = ?', userId);
  return result.changes;
}

/** Runs SQLite's fast structural check. Returns ok only for "ok". */
export async function checkDatabaseIntegrity(
  db: SQLiteDatabase
): Promise<DatabaseIntegrityResult> {
  const row = await db.getFirstAsync<Record<string, unknown>>('PRAGMA quick_check');
  const firstValue = row ? Object.values(row)[0] : undefined;
  const detail = typeof firstValue === 'string' ? firstValue : String(firstValue ?? '');
  return { ok: detail === 'ok', detail: detail || 'unknown' };
}

/** Refreshes the query planner statistics without rewriting the database. */
export async function optimizeDatabase(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA optimize;');
}

/**
 * Rewrites the database file to reclaim free pages. Call only while idle and
 * outside a transaction; VACUUM locks the connection for the duration.
 */
export async function compactDatabase(
  db: SQLiteDatabase
): Promise<DatabaseCompactResult> {
  const pageSize = await readPragmaNumber(db, 'PRAGMA page_size', 'page_size');
  const freeBefore = await readPragmaNumber(
    db,
    'PRAGMA freelist_count',
    'freelist_count'
  );

  await db.execAsync('VACUUM;');
  await optimizeDatabase(db);

  const freeAfter = await readPragmaNumber(
    db,
    'PRAGMA freelist_count',
    'freelist_count'
  );

  return { freedBytes: Math.max(0, (freeBefore - freeAfter) * pageSize) };
}

/** Small, safe maintenance pass scheduled after the first paint. */
export async function runStartupMaintenance(
  db: SQLiteDatabase,
  now = Date.now()
): Promise<void> {
  await pruneExpiredSessions(db, now);
  await runRetentionCleanup(db, now);
  await optimizeDatabase(db);
}
