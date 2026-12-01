import { DatabaseSync } from 'node:sqlite';

import type { SQLiteDatabase } from 'expo-sqlite';

type TestDatabase = SQLiteDatabase & { close(): void };

/**
 * Test-only adapter over Node's built-in SQLite. It mirrors the tiny surface
 * expo-sqlite exposes to stores, so migrations and SQL are exercised for real
 * instead of being mocked.
 */
export function openTestDatabase(): TestDatabase {
  const raw = new DatabaseSync(':memory:');

  const db = {
    execAsync: async (sql: string) => {
      raw.exec(sql);
      return [];
    },
    getFirstAsync: async (sql: string, ...params: unknown[]) => {
      const statement = raw.prepare(sql);
      return statement.get(...(params as never[])) ?? null;
    },
    getAllAsync: async (sql: string, ...params: unknown[]) => {
      const statement = raw.prepare(sql);
      return statement.all(...(params as never[]));
    },
    runAsync: async (sql: string, ...params: unknown[]) => {
      const statement = raw.prepare(sql);
      const result = statement.run(...(params as never[]));

      return {
        lastInsertRowId: Number(result.lastInsertRowid),
        changes: Number(result.changes),
      };
    },
    close: () => raw.close(),
  };

  return db as unknown as TestDatabase;
}
