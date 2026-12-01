import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '../db-transaction';
import { localDayKey } from './rules';
import type {
  BriefLogEntry,
  MonitorFinding,
  MonitorItemState,
  MonitorRun,
} from './types';

type ItemRow = {
  fingerprint: string;
  user_id: number;
  source: MonitorFinding['source'];
  kind: MonitorFinding['kind'];
  first_seen_at: number;
  last_alerted_at: number | null;
  snoozed_until: number | null;
  resolved_at: number | null;
};

type RunRow = {
  id: number;
  user_id: number;
  started_at: number;
  finished_at: number | null;
  sources_json: string;
  found_count: number;
  error: string | null;
};

type CountRow = { count: number };
type IdRow = { id: string };

function toItemState(row: ItemRow): MonitorItemState {
  return {
    firstSeenAt: row.first_seen_at,
    lastAlertedAt: row.last_alerted_at,
    snoozedUntil: row.snoozed_until,
    resolvedAt: row.resolved_at,
  };
}

function localDayBounds(now: number): { start: number; end: number } {
  const date = new Date(now);
  return {
    start: new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(),
    end: new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime(),
  };
}

/**
 * Local persistence for findings, scan history and the daily brief log.
 * Every write is serialized through the shared transaction helper so a scan
 * can never collide with a chat turn on the single SQLite connection.
 */
export function getMonitorStore(db: SQLiteDatabase) {
  async function getItemState(fingerprint: string): Promise<MonitorItemState | undefined> {
    const row = await db.getFirstAsync<ItemRow>(
      `SELECT fingerprint, user_id, source, kind, first_seen_at,
              last_alerted_at, snoozed_until, resolved_at
       FROM monitor_items WHERE fingerprint = ?`,
      fingerprint
    );

    return row ? toItemState(row) : undefined;
  }

  return {
    getItemState,

    async listOpenItems(userId: number): Promise<ItemRow[]> {
      return db.getAllAsync<ItemRow>(
        `SELECT fingerprint, user_id, source, kind, first_seen_at,
                last_alerted_at, snoozed_until, resolved_at
         FROM monitor_items
         WHERE user_id = ? AND resolved_at IS NULL
         ORDER BY first_seen_at DESC`,
        userId
      );
    },

    async listMutedChannelIds(userId: number): Promise<Set<string>> {
      const rows = await db.getAllAsync<IdRow>(
        `SELECT id FROM channels
         WHERE user_id = ? AND muted = 1 AND archived_at IS NULL`,
        userId
      );
      return new Set(rows.map((row) => row.id));
    },

    /**
     * Upserts this scan's findings. A previously resolved fingerprint that
     * reappears starts a new episode; items not seen are marked resolved.
     */
    async syncFindings(
      userId: number,
      findings: readonly MonitorFinding[],
      now: number
    ): Promise<void> {
      await runInTransaction(db, async () => {
        const seen = new Set<string>();

        for (const finding of findings) {
          seen.add(finding.fingerprint);
          const row = await db.getFirstAsync<{ first_seen_at: number; resolved_at: number | null }>(
            `SELECT first_seen_at, resolved_at FROM monitor_items
             WHERE fingerprint = ? AND user_id = ?`,
            finding.fingerprint,
            userId
          );

          if (!row) {
            await db.runAsync(
              `INSERT INTO monitor_items
                 (fingerprint, user_id, source, kind, first_seen_at, last_alerted_at, snoozed_until, resolved_at)
               VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL)`,
              finding.fingerprint,
              userId,
              finding.source,
              finding.kind,
              now
            );
            continue;
          }

          if (row.resolved_at != null) {
            await db.runAsync(
              `UPDATE monitor_items
               SET first_seen_at = ?, last_alerted_at = NULL, snoozed_until = NULL, resolved_at = NULL
               WHERE fingerprint = ? AND user_id = ?`,
              now,
              finding.fingerprint,
              userId
            );
          }
        }

        const open = await db.getAllAsync<{ fingerprint: string }>(
          `SELECT fingerprint FROM monitor_items
           WHERE user_id = ? AND resolved_at IS NULL`,
          userId
        );

        for (const item of open) {
          if (!seen.has(item.fingerprint)) {
            await db.runAsync(
              `UPDATE monitor_items SET resolved_at = ?
               WHERE fingerprint = ? AND user_id = ? AND resolved_at IS NULL`,
              now,
              item.fingerprint,
              userId
            );
          }
        }
      });
    },

    async recordScan(input: {
      userId: number;
      startedAt: number;
      finishedAt: number;
      sources: readonly string[];
      foundCount: number;
      error: string | null;
    }): Promise<number> {
      return runInTransaction(db, async () => {
        const result = await db.runAsync(
          `INSERT INTO monitor_runs
             (user_id, started_at, finished_at, sources_json, found_count, error)
           VALUES (?, ?, ?, ?, ?, ?)`,
          input.userId,
          input.startedAt,
          input.finishedAt,
          JSON.stringify([...input.sources]),
          input.foundCount,
          input.error
        );

        await db.runAsync(
          `DELETE FROM monitor_runs
           WHERE user_id = ? AND id NOT IN (
             SELECT id FROM monitor_runs
             WHERE user_id = ?
             ORDER BY started_at DESC, id DESC
             LIMIT 50
           )`,
          input.userId,
          input.userId
        );

        return Number(result.lastInsertRowId);
      });
    },

    async listRuns(userId: number, limit = 10): Promise<MonitorRun[]> {
      const rows = await db.getAllAsync<RunRow>(
        `SELECT id, user_id, started_at, finished_at, sources_json, found_count, error
         FROM monitor_runs WHERE user_id = ?
         ORDER BY started_at DESC, id DESC LIMIT ?`,
        userId,
        limit
      );

      return rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
        sourcesJson: row.sources_json,
        foundCount: row.found_count,
        error: row.error,
      }));
    },

    async markAlerted(fingerprint: string, now: number): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE monitor_items SET last_alerted_at = ?
           WHERE fingerprint = ? AND resolved_at IS NULL`,
          now,
          fingerprint
        );
      });
    },

    async snooze(fingerprint: string, until: number, now: number): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE monitor_items SET snoozed_until = ?, last_alerted_at = ?
           WHERE fingerprint = ? AND resolved_at IS NULL`,
          until,
          now,
          fingerprint
        );
      });
    },

    async dismiss(fingerprint: string, now: number): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE monitor_items SET resolved_at = ?, snoozed_until = NULL
           WHERE fingerprint = ?`,
          now,
          fingerprint
        );
      });
    },

    async countAlertsToday(userId: number, now: number): Promise<number> {
      const { start, end } = localDayBounds(now);
      const row = await db.getFirstAsync<CountRow>(
        `SELECT COUNT(*) AS count FROM monitor_items
         WHERE user_id = ? AND last_alerted_at >= ? AND last_alerted_at < ?`,
        userId,
        start,
        end
      );
      return row?.count ?? 0;
    },

    async hasBriefForDate(userId: number, localDate = localDayKey(Date.now())): Promise<boolean> {
      const row = await db.getFirstAsync<{ message_id: number }>(
        `SELECT message_id FROM brief_log WHERE user_id = ? AND local_date = ?`,
        userId,
        localDate
      );
      return row != null;
    },

    async recordBrief(entry: BriefLogEntry): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `INSERT OR IGNORE INTO brief_log (user_id, local_date, message_id)
           VALUES (?, ?, ?)`,
          entry.userId,
          entry.localDate,
          entry.messageId
        );
      });
    },

    async listBriefs(userId: number, limit = 30): Promise<BriefLogEntry[]> {
      const rows = await db.getAllAsync<{ user_id: number; local_date: string; message_id: number }>(
        `SELECT user_id, local_date, message_id FROM brief_log
         WHERE user_id = ? ORDER BY local_date DESC LIMIT ?`,
        userId,
        limit
      );

      return rows.map((row) => ({
        userId: row.user_id,
        localDate: row.local_date,
        messageId: row.message_id,
      }));
    },
  };
}

export type MonitorStore = ReturnType<typeof getMonitorStore>;
