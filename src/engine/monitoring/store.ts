import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';
import { localDayKey } from '@/engine/monitoring/rules';
import type {
  BriefLogEntry,
  BriefTrigger,
  MonitorFinding,
  MonitorItemRow,
  MonitorItemState,
  MonitorRun,
  MonitorSource,
  MonitorSourceStatus,
  StoredBrief,
} from '@/engine/monitoring/types';

type ItemRow = {
  fingerprint: string;
  user_id: number;
  source: MonitorSource;
  kind: MonitorFinding['kind'];
  title: string | null;
  detail: string | null;
  source_ref: string | null;
  occurred_at: number | null;
  first_seen_at: number;
  last_seen_at: number | null;
  last_alerted_at: number | null;
  snoozed_until: number | null;
  resolved_at: number | null;
  deep_link: string | null;
  priority: number;
};

type SourceStatusRow = {
  source: MonitorSource;
  state: MonitorSourceStatus['state'];
  detail: string | null;
  checked_at: number;
};

type BriefRow = {
  id: number;
  user_id: number;
  local_date: string;
  generated_at: number;
  trigger: BriefTrigger;
  verified_text: string;
  ai_summary: string | null;
  items_json: string;
  source_status_json: string;
  message_id: number | null;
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
type OpenFingerprintRow = { fingerprint: string; source: MonitorSource };

const ITEM_COLUMNS = `fingerprint, user_id, source, kind, title, detail, source_ref,
  occurred_at, first_seen_at, last_seen_at, last_alerted_at, snoozed_until,
  resolved_at, deep_link, priority`;

function toItemState(row: Pick<ItemRow, 'first_seen_at' | 'last_alerted_at' | 'snoozed_until' | 'resolved_at'>): MonitorItemState {
  return {
    firstSeenAt: row.first_seen_at,
    lastAlertedAt: row.last_alerted_at,
    snoozedUntil: row.snoozed_until,
    resolvedAt: row.resolved_at,
  };
}

function toItemRow(row: ItemRow): MonitorItemRow {
  return {
    fingerprint: row.fingerprint,
    userId: row.user_id,
    source: row.source,
    kind: row.kind,
    title: row.title,
    detail: row.detail,
    sourceRef: row.source_ref,
    occurredAt: row.occurred_at,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    lastAlertedAt: row.last_alerted_at,
    snoozedUntil: row.snoozed_until,
    resolvedAt: row.resolved_at,
    deepLink: row.deep_link,
    priority: row.priority ?? 0,
  };
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toBrief(row: BriefRow): StoredBrief {
  return {
    id: row.id,
    userId: row.user_id,
    localDate: row.local_date,
    generatedAt: row.generated_at,
    trigger: row.trigger === 'manual' ? 'manual' : 'scheduled',
    verifiedText: row.verified_text,
    aiSummary: row.ai_summary,
    items: parseJson<StoredBrief['items']>(row.items_json, []),
    sourceStatuses: parseJson<StoredBrief['sourceStatuses']>(row.source_status_json, []),
    messageId: row.message_id,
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
 * Local persistence for findings, source health, scan history and stored
 * briefs. Every write is serialized through the shared transaction helper so a
 * scan can never collide with a chat turn on the single SQLite connection.
 */
export function getMonitorStore(db: SQLiteDatabase) {
  async function getItemState(
    userId: number,
    fingerprint: string
  ): Promise<MonitorItemState | undefined> {
    const row = await db.getFirstAsync<ItemRow>(
      `SELECT ${ITEM_COLUMNS} FROM monitor_items
       WHERE user_id = ? AND fingerprint = ?`,
      userId,
      fingerprint
    );

    return row ? toItemState(row) : undefined;
  }

  async function readBrief(userId: number, localDate: string): Promise<StoredBrief | null> {
    const row = await db.getFirstAsync<BriefRow>(
      `SELECT id, user_id, local_date, generated_at, trigger, verified_text,
              ai_summary, items_json, source_status_json, message_id
       FROM monitor_briefs WHERE user_id = ? AND local_date = ?`,
      userId,
      localDate
    );

    return row ? toBrief(row) : null;
  }

  return {
    getItemState,

    async listOpenItems(userId: number): Promise<MonitorItemRow[]> {
      const rows = await db.getAllAsync<ItemRow>(
        `SELECT ${ITEM_COLUMNS} FROM monitor_items
         WHERE user_id = ? AND resolved_at IS NULL
         ORDER BY priority DESC, COALESCE(occurred_at, first_seen_at) ASC, fingerprint ASC`,
        userId
      );

      return rows.map(toItemRow);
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
     * reappears starts a new episode. Items are resolved only for sources that
     * completed a scan this run, so a network failure never erases evidence.
     */
    async syncFindings(
      userId: number,
      findings: readonly MonitorFinding[],
      now: number,
      options: { scannedSources?: readonly MonitorSource[] } = {}
    ): Promise<void> {
      await runInTransaction(db, async () => {
        const seen = new Set<string>();

        for (const finding of findings) {
          seen.add(finding.fingerprint);
          const row = await db.getFirstAsync<{
            first_seen_at: number;
            resolved_at: number | null;
          }>(
            `SELECT first_seen_at, resolved_at FROM monitor_items
             WHERE user_id = ? AND fingerprint = ?`,
            userId,
            finding.fingerprint
          );
          const priority = finding.priority ?? 0;
          const occurredAt = finding.occurredAt || now;

          if (!row) {
            await db.runAsync(
              `INSERT INTO monitor_items
                 (fingerprint, user_id, source, kind, title, detail, source_ref,
                  occurred_at, first_seen_at, last_seen_at, last_alerted_at,
                  snoozed_until, resolved_at, deep_link, priority)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)`,
              finding.fingerprint,
              userId,
              finding.source,
              finding.kind,
              finding.title || null,
              finding.detail || null,
              finding.sourceRef || null,
              occurredAt,
              now,
              now,
              finding.deepLink || null,
              priority
            );
            continue;
          }

          if (row.resolved_at != null) {
            await db.runAsync(
              `UPDATE monitor_items
               SET source = ?, kind = ?, title = ?, detail = ?, source_ref = ?,
                   occurred_at = ?, first_seen_at = ?, last_seen_at = ?,
                   last_alerted_at = NULL, snoozed_until = NULL, resolved_at = NULL,
                   deep_link = ?, priority = ?
               WHERE user_id = ? AND fingerprint = ?`,
              finding.source,
              finding.kind,
              finding.title || null,
              finding.detail || null,
              finding.sourceRef || null,
              occurredAt,
              now,
              now,
              finding.deepLink || null,
              priority,
              userId,
              finding.fingerprint
            );
            continue;
          }

          await db.runAsync(
            `UPDATE monitor_items
             SET source = ?, kind = ?, title = ?, detail = ?, source_ref = ?,
                 occurred_at = ?, last_seen_at = ?, deep_link = ?, priority = ?
             WHERE user_id = ? AND fingerprint = ?`,
            finding.source,
            finding.kind,
            finding.title || null,
            finding.detail || null,
            finding.sourceRef || null,
            occurredAt,
            now,
            finding.deepLink || null,
            priority,
            userId,
            finding.fingerprint
          );
        }

        const open = await db.getAllAsync<OpenFingerprintRow>(
          `SELECT fingerprint, source FROM monitor_items
           WHERE user_id = ? AND resolved_at IS NULL`,
          userId
        );
        const resolveSources = options.scannedSources
          ? new Set(options.scannedSources)
          : null;

        for (const item of open) {
          if (seen.has(item.fingerprint)) continue;
          if (resolveSources && !resolveSources.has(item.source)) continue;

          await db.runAsync(
            `UPDATE monitor_items SET resolved_at = ?
             WHERE user_id = ? AND fingerprint = ? AND resolved_at IS NULL`,
            now,
            userId,
            item.fingerprint
          );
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

    async markAlerted(userId: number, fingerprint: string, now: number): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE monitor_items SET last_alerted_at = ?
           WHERE user_id = ? AND fingerprint = ? AND resolved_at IS NULL`,
          now,
          userId,
          fingerprint
        );
      });
    },

    async snooze(
      userId: number,
      fingerprint: string,
      until: number,
      now: number
    ): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE monitor_items SET snoozed_until = ?, last_alerted_at = ?
           WHERE user_id = ? AND fingerprint = ? AND resolved_at IS NULL`,
          until,
          now,
          userId,
          fingerprint
        );
      });
    },

    async dismiss(userId: number, fingerprint: string, now: number): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE monitor_items SET resolved_at = ?, snoozed_until = NULL
           WHERE user_id = ? AND fingerprint = ?`,
          now,
          userId,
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

    async upsertSourceStatuses(
      userId: number,
      statuses: readonly MonitorSourceStatus[]
    ): Promise<void> {
      if (statuses.length === 0) return;

      await runInTransaction(db, async () => {
        for (const status of statuses) {
          await db.runAsync(
            `INSERT INTO monitor_source_status (user_id, source, state, detail, checked_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(user_id, source) DO UPDATE SET
               state = excluded.state,
               detail = excluded.detail,
               checked_at = excluded.checked_at`,
            userId,
            status.source,
            status.state,
            status.detail,
            status.checkedAt
          );
        }
      });
    },

    async listSourceStatuses(userId: number): Promise<MonitorSourceStatus[]> {
      const rows = await db.getAllAsync<SourceStatusRow>(
        `SELECT source, state, detail, checked_at FROM monitor_source_status
         WHERE user_id = ? ORDER BY source ASC`,
        userId
      );

      return rows.map((row) => ({
        source: row.source,
        state: row.state,
        detail: row.detail,
        checkedAt: row.checked_at,
      }));
    },

    async saveBrief(input: {
      userId: number;
      localDate: string;
      generatedAt: number;
      trigger: BriefTrigger;
      verifiedText: string;
      aiSummary: string | null;
      items: StoredBrief['items'];
      sourceStatuses: readonly MonitorSourceStatus[];
      messageId?: number | null;
    }): Promise<StoredBrief> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `INSERT INTO monitor_briefs
             (user_id, local_date, generated_at, trigger, verified_text,
              ai_summary, items_json, source_status_json, message_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, local_date) DO UPDATE SET
             generated_at = excluded.generated_at,
             trigger = excluded.trigger,
             verified_text = excluded.verified_text,
             ai_summary = excluded.ai_summary,
             items_json = excluded.items_json,
             source_status_json = excluded.source_status_json,
             message_id = COALESCE(monitor_briefs.message_id, excluded.message_id)`,
          input.userId,
          input.localDate,
          input.generatedAt,
          input.trigger,
          input.verifiedText,
          input.aiSummary,
          JSON.stringify(input.items),
          JSON.stringify([...input.sourceStatuses]),
          input.messageId ?? null
        );

        await db.runAsync(
          `DELETE FROM monitor_briefs
           WHERE user_id = ? AND local_date NOT IN (
             SELECT local_date FROM monitor_briefs
             WHERE user_id = ? ORDER BY local_date DESC LIMIT 60
           )`,
          input.userId,
          input.userId
        );
      });

      const saved = await readBrief(input.userId, input.localDate);
      if (!saved) throw new Error('Could not read back the stored brief.');
      return saved;
    },

    async getBriefForDate(userId: number, localDate: string): Promise<StoredBrief | null> {
      return readBrief(userId, localDate);
    },

    async listBriefs(userId: number, limit = 30): Promise<StoredBrief[]> {
      const rows = await db.getAllAsync<BriefRow>(
        `SELECT id, user_id, local_date, generated_at, trigger, verified_text,
                ai_summary, items_json, source_status_json, message_id
         FROM monitor_briefs WHERE user_id = ?
         ORDER BY local_date DESC LIMIT ?`,
        userId,
        limit
      );

      return rows.map(toBrief);
    },

    async markBriefDelivered(input: {
      userId: number;
      localDate: string;
      messageId: number;
    }): Promise<void> {
      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE monitor_briefs SET message_id = ?
           WHERE user_id = ? AND local_date = ?`,
          input.messageId,
          input.userId,
          input.localDate
        );
        await db.runAsync(
          `INSERT OR IGNORE INTO brief_log (user_id, local_date, message_id)
           VALUES (?, ?, ?)`,
          input.userId,
          input.localDate,
          input.messageId
        );
      });
    },

    async hasBriefForDate(userId: number, localDate = localDayKey(Date.now())): Promise<boolean> {
      const row = await db.getFirstAsync<{ id: number }>(
        `SELECT id FROM monitor_briefs WHERE user_id = ? AND local_date = ?`,
        userId,
        localDate
      );
      return row != null;
    },

    /** Legacy delivery log, retained for chat history and existing databases. */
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

    async listBriefLog(userId: number, limit = 30): Promise<BriefLogEntry[]> {
      const rows = await db.getAllAsync<{
        user_id: number;
        local_date: string;
        message_id: number;
      }>(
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
