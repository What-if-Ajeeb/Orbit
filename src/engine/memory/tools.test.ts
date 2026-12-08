import { afterEach, describe, expect, it, vi } from 'vitest';

import { MASTER_AGENT } from '@/engine/permissions/agents';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import { MemoryStore } from '@/engine/memory/store';
import { MEMORY_TOOLS } from '@/engine/memory/tools';

vi.mock('expo-crypto', () => ({ randomUUID: () => `memory-${Math.random().toString(36).slice(2)}` }));

let db: TestDatabase;

afterEach(() => {
  db?.close();
});

function recallTool() {
  const tool = MEMORY_TOOLS.find((entry) => entry.definition.name === 'memory_recall');
  if (!tool) throw new Error('memory_recall tool missing');
  return tool;
}

async function seed() {
  db = createTestDatabase();
  const store = new MemoryStore(db);
  await store.remember({
    userId: 1,
    agentId: 'research',
    scope: 'agent',
    key: 'tone',
    value: 'research-concise',
  });
  await store.remember({
    userId: 1,
    agentId: 'master',
    scope: 'agent',
    key: 'master-note',
    value: 'master-only-value',
  });
}

describe('memory_recall cross-agent reads', () => {
  it('lets Master read a specialist’s memories by agentId', async () => {
    await seed();
    const result = await recallTool().execute(
      { db, userId: 1, agent: MASTER_AGENT },
      { agentId: 'research' }
    );
    const parsed = JSON.parse(result.content) as {
      ok: boolean;
      memories: { value: string }[];
    };

    expect(parsed.ok).toBe(true);
    expect(parsed.memories.map((m) => m.value)).toContain('research-concise');
    expect(parsed.memories.map((m) => m.value)).not.toContain('master-only-value');
  });

  it('denies a specialist reading another agent’s memories', async () => {
    await seed();
    const result = await recallTool().execute(
      { db, userId: 1, agent: { ...MASTER_AGENT, id: 'research' } },
      { agentId: 'master' }
    );

    expect(JSON.parse(result.content)).toMatchObject({ ok: false });
  });

  it('defaults to the asking agent’s own memories', async () => {
    await seed();
    const result = await recallTool().execute(
      { db, userId: 1, agent: { ...MASTER_AGENT, id: 'research' } },
      {}
    );
    const parsed = JSON.parse(result.content) as {
      memories: { value: string }[];
    };

    expect(parsed.memories.map((m) => m.value)).toContain('research-concise');
    expect(parsed.memories.map((m) => m.value)).not.toContain('master-only-value');
  });
});
