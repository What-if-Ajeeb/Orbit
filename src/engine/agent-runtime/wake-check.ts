import type { SQLiteDatabase } from 'expo-sqlite';

import type { AgentTaskSchedule } from '@/engine/agent-runtime/types';

export type ScheduledWakeDecision =
  | { wake: true; reason: 'always' | 'open-items' | 'unavailable' }
  | { wake: false; reason: 'no-open-items' };

type WakeRule = {
  type: 'monitor-open-items';
  /** Optional monitor source, e.g. `gmail` or `calendar`. */
  source?: string;
};

function wakeRule(input: Record<string, unknown>): WakeRule | null {
  const raw = input.wake;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const record = raw as Record<string, unknown>;
  if (record.type !== 'monitor-open-items') return null;

  return {
    type: 'monitor-open-items',
    ...(typeof record.source === 'string' && record.source.trim()
      ? { source: record.source.trim() }
      : {}),
  };
}

/**
 * Deterministic pre-check before a scheduled run wakes the agent.
 *
 * The default is `always`, so existing schedules are unchanged. A schedule can
 * opt into `wake: { type: 'monitor-open-items', source?: 'gmail' }` to skip the
 * model entirely when the user has no open monitoring item. The check is
 * read-only and fails open when the monitoring schema is unavailable.
 */
export async function shouldWakeScheduledRun(
  db: SQLiteDatabase,
  schedule: AgentTaskSchedule
): Promise<ScheduledWakeDecision> {
  const rule = wakeRule(schedule.input);
  if (!rule) return { wake: true, reason: 'always' };

  try {
    const row = rule.source
      ? await db.getFirstAsync<{ count: number }>(
          `SELECT COUNT(*) AS count FROM monitor_items
           WHERE user_id = ? AND resolved_at IS NULL AND source = ?`,
          schedule.userId,
          rule.source
        )
      : await db.getFirstAsync<{ count: number }>(
          `SELECT COUNT(*) AS count FROM monitor_items
           WHERE user_id = ? AND resolved_at IS NULL`,
          schedule.userId
        );

    return Number(row?.count ?? 0) > 0
      ? { wake: true, reason: 'open-items' }
      : { wake: false, reason: 'no-open-items' };
  } catch {
    // Monitoring is optional. A missing table must never stop a schedule.
    return { wake: true, reason: 'unavailable' };
  }
}
