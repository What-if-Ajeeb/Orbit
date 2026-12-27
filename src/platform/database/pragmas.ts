import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Connection-level SQLite settings.
 *
 * `journal_mode = WAL` persists in the database file, but `foreign_keys`,
 * `busy_timeout`, `synchronous`, `temp_store` and `cache_size` apply per
 * connection. They must run on every open, before the schema version check,
 * not only on a fresh install.
 */
export const CONNECTION_PRAGMAS = [
  'PRAGMA journal_mode = WAL',
  'PRAGMA synchronous = NORMAL',
  'PRAGMA foreign_keys = ON',
  'PRAGMA busy_timeout = 5000',
  'PRAGMA temp_store = MEMORY',
  'PRAGMA cache_size = -8000',
] as const;

/** Applies the per-connection settings required by every database open. */
export async function applyConnectionPragmas(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`${CONNECTION_PRAGMAS.join(';\n')};`);
}
