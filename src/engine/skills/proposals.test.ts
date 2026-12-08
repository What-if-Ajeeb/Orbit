import { afterEach, describe, expect, it, vi } from 'vitest';

import { saveSkillManifestVersion } from '@/engine/skills/skills';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import { listRecentAgentSkillLifecycleEvents, listSkillLifecycleEvents } from '@/engine/skills/history';
import {
  approveSkillProposal,
  listAgentAuthoredSkills,
  listSkillProposals,
  rejectSkillProposal,
  rollbackAgentSkill,
  setAgentSkillEnabled,
  stageSkillProposal,
} from '@/engine/skills/proposals';

vi.mock('expo-crypto', () => {
  let counter = 0;
  return { randomUUID: () => `proposal-uuid-${++counter}` };
});

let db: TestDatabase;

afterEach(() => {
  db?.close();
});

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id: 'skill_agent_weekly_review',
    name: 'Weekly review',
    description: 'Collect completed tasks and write a short review.',
    version: '1.0.0',
    enabled: true,
    autoLoad: false,
    capabilities: [
      {
        name: 'draft',
        description: 'Draft a weekly review from completed tasks.',
        inputSchema: {
          type: 'object',
          properties: { week: { type: 'string' } },
          required: ['week'],
          additionalProperties: false,
        },
        steps: [{ tool: 'list_tasks', map: { week: 'week' } }],
      },
    ],
    ...overrides,
  };
}

describe('agent-authored skill proposals', () => {
  it('stages a disabled, integrity-checked proposal', async () => {
    db = createTestDatabase();
    const result = await stageSkillProposal(db, {
      manifest: manifest(),
      userId: 1,
      agentId: 'master',
    });

    expect(result.duplicate).toBe(false);
    expect(result.proposal.skillId).toBe('skill_agent_weekly_review');
    expect(result.proposal.warnings).toEqual([]);

    const row = db.raw
      .prepare('SELECT enabled, auto_load FROM skills WHERE id = ?')
      .get('skill_agent_weekly_review') as { enabled: number; auto_load: number };
    expect(row.enabled).toBe(0);
    expect(row.auto_load).toBe(0);

    const version = db.raw
      .prepare('SELECT source FROM skill_versions WHERE skill_id = ?')
      .get('skill_agent_weekly_review') as { source: string };
    expect(version.source).toBe('agent_proposed');

    const proposals = await listSkillProposals(db);
    expect(proposals.map((entry) => entry.skillId)).toEqual(['skill_agent_weekly_review']);

    const all = await listAgentAuthoredSkills(db);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      skillId: 'skill_agent_weekly_review',
      status: 'pending',
    });
  });

  it('is idempotent for the exact same proposal', async () => {
    db = createTestDatabase();
    await stageSkillProposal(db, { manifest: manifest(), userId: 1 });
    const second = await stageSkillProposal(db, { manifest: manifest(), userId: 1 });

    expect(second.duplicate).toBe(true);
    const count = db.raw
      .prepare('SELECT COUNT(*) AS count FROM skills WHERE id = ?')
      .get('skill_agent_weekly_review') as { count: number };
    expect(count.count).toBe(1);
  });

  it('activates only through the approval path', async () => {
    db = createTestDatabase();
    await stageSkillProposal(db, { manifest: manifest(), userId: 1 });

    const transition = await approveSkillProposal(db, 'skill_agent_weekly_review');

    expect(transition.state).toBe('active');
    const row = db.raw
      .prepare('SELECT enabled FROM skills WHERE id = ?')
      .get('skill_agent_weekly_review') as { enabled: number };
    expect(row.enabled).toBe(1);
    expect(await listSkillProposals(db)).toEqual([]);
    expect(await listAgentAuthoredSkills(db)).toMatchObject([
      { skillId: 'skill_agent_weekly_review', status: 'active' },
    ]);
  });

  it('rejects a proposal without touching active skills', async () => {
    db = createTestDatabase();
    await stageSkillProposal(db, { manifest: manifest(), userId: 1 });

    await expect(rejectSkillProposal(db, 'skill_agent_weekly_review')).resolves.toBe(true);

    const row = db.raw
      .prepare('SELECT id FROM skills WHERE id = ?')
      .get('skill_agent_weekly_review');
    expect(row).toBeUndefined();
  });

  it('rejects impersonation and auto-load proposals', async () => {
    db = createTestDatabase();

    await expect(
      stageSkillProposal(db, {
        manifest: manifest({ id: 'skill_web_search' }),
        userId: 1,
      })
    ).rejects.toThrow(/skill_agent_/);

    await expect(
      stageSkillProposal(db, {
        manifest: manifest({ autoLoad: true }),
        userId: 1,
      })
    ).rejects.toThrow(/auto-load/);

    await expect(
      stageSkillProposal(db, {
        manifest: manifest({ enabled: false }),
        userId: 1,
      })
    ).rejects.toThrow(/enabled: true/);
  });

  it('records proposal decisions and supports disable, enable and rollback', async () => {
    db = createTestDatabase();
    await stageSkillProposal(db, {
      manifest: manifest(),
      userId: 1,
      agentId: 'master',
      taskId: 'task-1',
    });
    await approveSkillProposal(db, 'skill_agent_weekly_review');

    expect((await listSkillLifecycleEvents(db, 'skill_agent_weekly_review')).map((event) => event.event))
      .toEqual(['approved', 'proposed']);

    expect(await setAgentSkillEnabled(db, 'skill_agent_weekly_review', false)).toBe(true);
    expect(await listAgentAuthoredSkills(db)).toMatchObject([
      { skillId: 'skill_agent_weekly_review', status: 'disabled' },
    ]);
    expect(await listSkillProposals(db)).toEqual([]);

    expect(await setAgentSkillEnabled(db, 'skill_agent_weekly_review', true)).toBe(true);
    expect(await listAgentAuthoredSkills(db)).toMatchObject([
      { skillId: 'skill_agent_weekly_review', status: 'active' },
    ]);

    await db.runAsync(
      'UPDATE skill_versions SET created_at = ? WHERE skill_id = ? AND version = ?',
      Date.now() - 60_000,
      'skill_agent_weekly_review',
      '1.0.0'
    );
    await saveSkillManifestVersion(db, manifest({ version: '2.0.0' }) as never, 'agent_proposed');
    await db.runAsync(
      'UPDATE skills SET version = ?, updated_at = ? WHERE id = ?',
      '2.0.0',
      Date.now(),
      'skill_agent_weekly_review'
    );

    const active = await listAgentAuthoredSkills(db);
    expect(active[0]).toMatchObject({ version: '2.0.0', status: 'active', canRollback: true });

    const transition = await rollbackAgentSkill(db, 'skill_agent_weekly_review');
    expect(transition).toMatchObject({ version: '1.0.0', state: 'rolled_back' });

    const events = await listRecentAgentSkillLifecycleEvents(db);
    expect(events.map((event) => event.event)).toEqual(
      expect.arrayContaining(['rolled_back', 'enabled', 'disabled', 'approved', 'proposed'])
    );
  });

  it('fails closed when the proposal id already exists', async () => {
    db = createTestDatabase();
    db.raw
      .prepare(
        `INSERT INTO skills (id, name, description, version, capabilities, enabled, auto_load, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, 0, 0)`
      )
      .run('skill_agent_weekly_review', 'Existing', 'Existing skill', '1.0.0', '[]');

    await expect(
      stageSkillProposal(db, { manifest: manifest(), userId: 1 })
    ).rejects.toThrow(/already exists/);
  });
});
