import type { SQLiteDatabase } from 'expo-sqlite';

import { stableJson } from '@/engine/agent-runtime/hash';

export const SKILL_LIFECYCLE_EVENT_KINDS = [
  'proposed',
  'approved',
  'rejected',
  'enabled',
  'disabled',
  'rolled_back',
] as const;

export type SkillLifecycleEventKind = (typeof SKILL_LIFECYCLE_EVENT_KINDS)[number];

export type SkillLifecycleEvent = {
  id: number;
  skillId: string;
  version: string;
  event: SkillLifecycleEventKind;
  previousVersion: string | null;
  actor: 'agent' | 'user';
  detail: Record<string, unknown>;
  createdAt: number;
};

type SkillLifecycleEventRow = {
  id: number;
  skill_id: string;
  version: string;
  event: string;
  previous_version: string | null;
  actor: string;
  detail_json: string;
  created_at: number;
};

function isEventKind(value: string): value is SkillLifecycleEventKind {
  return (SKILL_LIFECYCLE_EVENT_KINDS as readonly string[]).includes(value);
}

function toEvent(row: SkillLifecycleEventRow): SkillLifecycleEvent | null {
  if (!isEventKind(row.event)) return null;

  let detail: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.detail_json) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      detail = parsed as Record<string, unknown>;
    }
  } catch {
    // A corrupt detail blob must not hide the decision itself.
  }

  return {
    id: row.id,
    skillId: row.skill_id,
    version: row.version,
    event: row.event,
    previousVersion: row.previous_version,
    actor: row.actor === 'agent' ? 'agent' : 'user',
    detail,
    createdAt: row.created_at,
  };
}

/**
 * Records one durable skill decision. History is best-effort: a missing or
 * locked table must never block approval, rejection, or rollback.
 */
export async function recordSkillLifecycleEvent(
  db: SQLiteDatabase,
  input: {
    skillId: string;
    version?: string;
    event: SkillLifecycleEventKind;
    previousVersion?: string | null;
    actor?: 'agent' | 'user';
    detail?: Record<string, unknown>;
    now?: number;
  }
): Promise<void> {
  try {
    await db.runAsync(
      `INSERT INTO skill_lifecycle_events
        (skill_id, version, event, previous_version, actor, detail_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      input.skillId,
      input.version ?? '',
      input.event,
      input.previousVersion ?? null,
      input.actor ?? 'user',
      stableJson(input.detail ?? {}).slice(0, 2_000),
      input.now ?? Date.now()
    );
  } catch (error) {
    console.warn('Could not record a skill lifecycle event.', error);
  }
}

export async function listSkillLifecycleEvents(
  db: SQLiteDatabase,
  skillId: string,
  limit = 20
): Promise<SkillLifecycleEvent[]> {
  try {
    const rows = (await db.getAllAsync(
      `SELECT id, skill_id, version, event, previous_version, actor, detail_json, created_at
       FROM skill_lifecycle_events
       WHERE skill_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      skillId,
      Math.max(1, Math.min(100, limit))
    )) as SkillLifecycleEventRow[];

    return rows.flatMap((row) => {
      const event = toEvent(row);
      return event ? [event] : [];
    });
  } catch {
    return [];
  }
}

/** Recent decisions across agent-authored skills, newest first. */
export async function listRecentAgentSkillLifecycleEvents(
  db: SQLiteDatabase,
  limit = 20
): Promise<SkillLifecycleEvent[]> {
  try {
    const rows = (await db.getAllAsync(
      `SELECT id, skill_id, version, event, previous_version, actor, detail_json, created_at
       FROM skill_lifecycle_events
       WHERE skill_id LIKE 'skill_agent_%'
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      Math.max(1, Math.min(100, limit))
    )) as SkillLifecycleEventRow[];

    return rows.flatMap((row) => {
      const event = toEvent(row);
      return event ? [event] : [];
    });
  } catch {
    return [];
  }
}
