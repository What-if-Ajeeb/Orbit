import type { SQLiteDatabase } from 'expo-sqlite';

type TransactionBody<T> = () => Promise<T>;

/**
 * Expo SQLite transactions share one connection. Starting a second transaction
 * before the first one finishes fails with "cannot start a transaction within a
 * transaction", so callers need a per-connection FIFO queue.
 *
 * The stored tail never rejects: a failed transaction must not block the ones
 * queued behind it.
 */
const tails = new WeakMap<SQLiteDatabase, Promise<void>>();

export function runInTransaction<T>(
  db: SQLiteDatabase,
  body: TransactionBody<T>
): Promise<T> {
  const previous = tails.get(db) ?? Promise.resolve();

  const queued = previous.then(async () => {
    await db.execAsync('BEGIN');

    try {
      const result = await body();
      await db.execAsync('COMMIT');
      return result;
    } catch (error) {
      try {
        await db.execAsync('ROLLBACK');
      } catch {
        // Preserve the original failure; a rollback failure is diagnostic only.
      }
      throw error;
    }
  });

  tails.set(
    db,
    queued.then(
      () => undefined,
      () => undefined
    )
  );

  return queued;
}
