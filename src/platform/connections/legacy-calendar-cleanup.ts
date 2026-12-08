import type { SQLiteDatabase } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';

import { runInTransaction } from '@/platform/database/db-transaction';
import { removeLegacyGoogleCalendarConnection } from '@/platform/connections/google';

const CLEANUP_KEY = 'orbit.cleanup.google_calendar.v1';

type CleanupDeps = {
  revoke?: (userId: number) => Promise<unknown>;
  marker?: {
    get: () => Promise<string | null>;
    set: (value: string) => Promise<void>;
  };
};

function defaultMarker() {
  return {
    get: () => SecureStore.getItemAsync(CLEANUP_KEY),
    set: (value: string) => SecureStore.setItemAsync(CLEANUP_KEY, value),
  };
}

/**
 * One-time removal of the retired Google Calendar connection. It revokes the
 * token when Google is reachable, deletes only the google_calendar token, and
 * clears calendar monitor cache rows that may contain Google deep links. Gmail
 * and Drive tokens are never touched.
 *
 * Runs after database initialization and is safe to call on every launch.
 */
export async function cleanupLegacyGoogleCalendar(
  db: SQLiteDatabase,
  deps: CleanupDeps = {}
): Promise<void> {
  const marker = deps.marker ?? defaultMarker();

  try {
    if ((await marker.get()) === 'done') {
      return;
    }
  } catch {
    // If the marker cannot be read, still try the cleanup. It is idempotent.
  }

  const revoke = deps.revoke ?? removeLegacyGoogleCalendarConnection;
  let tokensCleared = false;
  let cacheCleared = false;

  try {
    const users = await db.getAllAsync<{ id: number }>('SELECT id FROM users');

    for (const user of users) {
      try {
        await revoke(user.id);
      } catch {
        // Revocation is best effort; the local token removal still happens.
      }
    }

    tokensCleared = true;
  } catch {
    // A missing users table or a locked database must not break startup.
  }

  try {
    await runInTransaction(db, async () => {
      await db.runAsync("DELETE FROM monitor_items WHERE source = 'calendar'");
      await db.runAsync("DELETE FROM monitor_source_status WHERE source = 'calendar'");
    });
    cacheCleared = true;
  } catch {
    // Cache cleanup will retry on the next launch.
  }

  if (!tokensCleared || !cacheCleared) {
    return;
  }

  try {
    await marker.set('done');
  } catch {
    // The cleanup is idempotent, so a failed marker only costs a retry.
  }
}
