import type { SQLiteDatabase } from 'expo-sqlite';

import { stableJson } from '@/engine/agent-runtime/hash';
import { runInTransaction } from '@/platform/database/db-transaction';
import {
  activateSkillVersion,
  rollbackSkillVersion,
  saveSkillManifestVersion,
  type SkillVersionTransition,
} from '@/engine/skills/skills';

import { recordSkillLifecycleEvent } from '@/engine/skills/history';
import {
  lintSkillManifest,
  parseSkillManifest,
  type SkillManifest,
  type SkillManifestWarning,
} from '@/engine/skills/manifest';

/**
 * Agent-authored skills, approval-first.
 *
 * The agent may *propose* a data-only manifest; it can never activate one.
 * A proposal is a disabled `skills` row plus an immutable `skill_versions` row
 * with source `agent_proposed`. Approval runs the same verified activation path
 * as a built-in or user-installed skill, so a proposal cannot skip integrity,
 * policy, or lifecycle checks.
 */

export const AGENT_SKILL_PREFIX = 'skill_agent_';
export const MAX_PROPOSED_MANIFEST_CHARS = 16_000;

export type SkillProposal = {
  skillId: string;
  version: string;
  name: string;
  description: string;
  manifest: SkillManifest;
  warnings: SkillManifestWarning[];
  proposedAt: number;
};

export type AgentSkillStatus = 'pending' | 'active' | 'disabled';

/** A proposal plus its lifecycle state, for the approval surface. */
export type AgentSkillSummary = SkillProposal & {
  status: AgentSkillStatus;
  /** True when an older immutable version exists to roll back to. */
  canRollback: boolean;
};

type SkillRow = {
  id: string;
  version: string;
  name: string;
  description: string;
  enabled: number;
  auto_load: number;
  created_at: number;
};

type VersionRow = {
  version: string;
  manifest: string;
  source: string;
  created_at: number;
};

function proposalFrom(
  row: SkillRow,
  manifest: SkillManifest,
  proposedAt: number
): SkillProposal {
  return {
    skillId: row.id,
    version: row.version,
    name: row.name,
    description: row.description,
    manifest,
    warnings: lintSkillManifest(manifest),
    proposedAt,
  };
}

/**
 * Validates and stages a proposal. Repeated identical proposals are idempotent;
 * a proposal that collides with an existing active skill fails closed.
 */
export async function stageSkillProposal(
  db: SQLiteDatabase,
  input: {
    manifest: unknown;
    userId: number;
    agentId?: string;
    taskId?: string;
    now?: number;
  }
): Promise<{ proposal: SkillProposal; duplicate: boolean }> {
  const manifest = parseSkillManifest(input.manifest);

  if (!manifest.id.startsWith(AGENT_SKILL_PREFIX)) {
    throw new Error(`Agent-authored skills must use the ${AGENT_SKILL_PREFIX} id prefix.`);
  }
  if (!manifest.enabled) {
    throw new Error('A proposed skill must set enabled: true; approval controls activation.');
  }
  if (manifest.autoLoad) {
    throw new Error('An agent-authored skill cannot auto-load; enable it explicitly after approval.');
  }
  if (stableJson(manifest).length > MAX_PROPOSED_MANIFEST_CHARS) {
    throw new Error(
      `A proposed skill manifest must stay under ${MAX_PROPOSED_MANIFEST_CHARS} characters.`
    );
  }

  const existing = (await db.getFirstAsync(
    `SELECT id, version, name, description, enabled, auto_load, created_at
     FROM skills WHERE id = ?`,
    manifest.id
  )) as SkillRow | null;

  const now = input.now ?? Date.now();

  if (existing) {
    const version = (await db.getFirstAsync(
      `SELECT version, manifest, source, created_at FROM skill_versions
       WHERE skill_id = ? AND version = ?`,
      manifest.id,
      manifest.version
    )) as VersionRow | null;

    if (
      existing.enabled === 0 &&
      existing.version === manifest.version &&
      version?.source === 'agent_proposed'
    ) {
      return {
        proposal: proposalFrom(existing, manifest, existing.created_at),
        duplicate: true,
      };
    }

    throw new Error(
      `Skill ${manifest.id} already exists or is already proposed at another version.`
    );
  }

  await runInTransaction(db, async () => {
    await db.runAsync(
      `INSERT INTO skills (
        id, name, description, version, capabilities, enabled, auto_load, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      manifest.id,
      manifest.name,
      manifest.description,
      manifest.version,
      stableJson(manifest.capabilities),
      now,
      now
    );
    await saveSkillManifestVersion(db, manifest, 'agent_proposed');
  });

  await recordSkillLifecycleEvent(db, {
    skillId: manifest.id,
    version: manifest.version,
    event: 'proposed',
    actor: 'agent',
    detail: {
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.taskId ? { taskId: input.taskId } : {}),
    },
    now,
  });

  return {
    proposal: proposalFrom(
      {
        id: manifest.id,
        version: manifest.version,
        name: manifest.name,
        description: manifest.description,
        enabled: 0,
        auto_load: 0,
        created_at: now,
      },
      manifest,
      now
    ),
    duplicate: false,
  };
}

function parseProposalManifest(raw: string): SkillManifest | null {
  try {
    return parseSkillManifest(JSON.parse(raw));
  } catch {
    return null;
  }
}

type AgentSkillRow = SkillRow & {
  manifest: string;
  source: string;
  version_created_at: number;
  ever_approved: number;
  older_versions: number;
};

async function readAgentSkillRows(db: SQLiteDatabase): Promise<AgentSkillRow[]> {
  return (await db.getAllAsync(
    `SELECT s.id, s.version, s.name, s.description, s.enabled, s.auto_load, s.created_at,
            v.manifest, v.source, v.created_at AS version_created_at,
            EXISTS(
              SELECT 1 FROM skill_lifecycle_events AS e
              WHERE e.skill_id = s.id AND e.event = 'approved'
            ) AS ever_approved,
            (
              SELECT COUNT(*) FROM skill_versions AS older
              WHERE older.skill_id = s.id AND older.created_at < v.created_at
            ) AS older_versions
     FROM skills AS s
     JOIN skill_versions AS v
       ON v.skill_id = s.id AND v.version = s.version
     WHERE v.source = 'agent_proposed'
     ORDER BY v.created_at DESC, s.id ASC`
  )) as AgentSkillRow[];
}

function summaryFrom(row: AgentSkillRow): AgentSkillSummary | null {
  if (row.source !== 'agent_proposed') return null;
  const manifest = parseProposalManifest(row.manifest);
  if (!manifest) return null;

  const status: AgentSkillStatus =
    row.enabled === 1 ? 'active' : row.ever_approved === 1 ? 'disabled' : 'pending';

  return {
    ...proposalFrom(row, manifest, row.version_created_at),
    status,
    canRollback: Number(row.older_versions ?? 0) > 0,
  };
}

/** Pending and active agent-authored skills, newest proposal first. */
export async function listAgentAuthoredSkills(
  db: SQLiteDatabase
): Promise<AgentSkillSummary[]> {
  return (await readAgentSkillRows(db)).flatMap((row) => {
    const summary = summaryFrom(row);
    return summary ? [summary] : [];
  });
}

export async function listSkillProposals(db: SQLiteDatabase): Promise<SkillProposal[]> {
  return (await listAgentAuthoredSkills(db))
    .filter((entry) => entry.status === 'pending')
    .map((entry) => ({
      skillId: entry.skillId,
      version: entry.version,
      name: entry.name,
      description: entry.description,
      manifest: entry.manifest,
      warnings: entry.warnings,
      proposedAt: entry.proposedAt,
    }));
}

/**
 * Activates a pending proposal through the immutable-version path. The caller
 * must be trusted UI code; an agent tool never reaches this function.
 */
export async function approveSkillProposal(
  db: SQLiteDatabase,
  skillId: string
): Promise<SkillVersionTransition> {
  const row = (await db.getFirstAsync(
    `SELECT s.version, s.enabled, v.source
     FROM skills AS s
     JOIN skill_versions AS v ON v.skill_id = s.id AND v.version = s.version
     WHERE s.id = ?`,
    skillId
  )) as { version: string; enabled: number; source: string } | null;

  if (!row) throw new Error(`Skill proposal ${skillId} was not found.`);
  if (row.enabled !== 0) throw new Error(`Skill ${skillId} is already active.`);
  if (row.source !== 'agent_proposed') {
    throw new Error(`Skill ${skillId} is not an agent proposal.`);
  }

  const transition = await activateSkillVersion(db, skillId, row.version);
  await recordSkillLifecycleEvent(db, {
    skillId,
    version: transition.version,
    event: 'approved',
    previousVersion: transition.previousVersion,
    actor: 'user',
  });
  return transition;
}

/** Deletes a pending proposal without touching active skills. */
export async function rejectSkillProposal(
  db: SQLiteDatabase,
  skillId: string
): Promise<boolean> {
  const row = (await db.getFirstAsync(
    'SELECT version, enabled FROM skills WHERE id = ?',
    skillId
  )) as { version: string; enabled: number } | null;

  if (!row || row.enabled !== 0) return false;

  const proposal = await db.getFirstAsync(
    `SELECT 1 FROM skill_versions
     WHERE skill_id = ? AND version = ? AND source = 'agent_proposed'`,
    skillId,
    row.version
  );
  if (!proposal) return false;

  await runInTransaction(db, async () => {
    await db.runAsync(
      `DELETE FROM skill_versions WHERE skill_id = ? AND source = 'agent_proposed'`,
      skillId
    );
    await db.runAsync('DELETE FROM skills WHERE id = ? AND enabled = 0', skillId);
  });

  await recordSkillLifecycleEvent(db, {
    skillId,
    version: row.version,
    event: 'rejected',
    actor: 'user',
  });

  return true;
}

/**
 * User-controlled pause for an approved agent skill. The immutable version and
 * its history stay in place; the skill simply stops being available to the
 * agent until the user enables it again.
 */
export async function setAgentSkillEnabled(
  db: SQLiteDatabase,
  skillId: string,
  enabled: boolean
): Promise<boolean> {
  const row = (await db.getFirstAsync(
    `SELECT s.version, s.enabled, v.source
     FROM skills AS s
     JOIN skill_versions AS v ON v.skill_id = s.id AND v.version = s.version
     WHERE s.id = ?`,
    skillId
  )) as { version: string; enabled: number; source: string } | null;

  if (!row || row.source !== 'agent_proposed') return false;
  if ((row.enabled === 1) === enabled) return false;

  await db.runAsync(
    'UPDATE skills SET enabled = ?, updated_at = ? WHERE id = ?',
    enabled ? 1 : 0,
    Date.now(),
    skillId
  );
  await recordSkillLifecycleEvent(db, {
    skillId,
    version: row.version,
    event: enabled ? 'enabled' : 'disabled',
    actor: 'user',
  });
  return true;
}

/** Rolls an active agent skill back to its previous immutable version. */
export async function rollbackAgentSkill(
  db: SQLiteDatabase,
  skillId: string
): Promise<SkillVersionTransition> {
  const row = (await db.getFirstAsync(
    `SELECT s.version, s.enabled, v.source
     FROM skills AS s
     JOIN skill_versions AS v ON v.skill_id = s.id AND v.version = s.version
     WHERE s.id = ?`,
    skillId
  )) as { version: string; enabled: number; source: string } | null;

  if (!row) throw new Error(`Skill ${skillId} was not found.`);
  if (row.source !== 'agent_proposed') {
    throw new Error(`Skill ${skillId} is not an agent skill.`);
  }
  if (row.enabled !== 1) throw new Error(`Skill ${skillId} is not active.`);

  const transition = await rollbackSkillVersion(db, skillId);
  await recordSkillLifecycleEvent(db, {
    skillId,
    version: transition.version,
    event: 'rolled_back',
    previousVersion: transition.previousVersion,
    actor: 'user',
  });
  return transition;
}
