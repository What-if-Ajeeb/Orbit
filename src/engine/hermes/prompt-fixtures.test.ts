import { describe, expect, it, vi } from 'vitest';

import { hashChain } from '@/engine/agent-runtime/hash';
import { parseSkillManifest } from '@/engine/skills/manifest';

import { buildMemorySnapshot } from '@/engine/hermes/memory-budget';
import { parseSkillBundleManifest } from '@/engine/hermes/skill-bundles';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-prompt-fixture' }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));
vi.mock('@/engine/agent-runtime/agent-settings', () => ({ filterAllowedTools: (tools: unknown[]) => tools }));
vi.mock('@/engine/ai/tools', () => ({
  listAgentTools: () => [
    { name: 'create_task' },
    { name: 'list_tasks' },
    { name: 'memory_remember' },
  ],
}));
vi.mock('@/engine/memory/prompt', () => ({
  buildMemoryPromptSection: async () => 'Persistent memory: fixture fact',
}));
// The prompt contract must not depend on the machine's locale or timezone.
// Pin only the two display helpers; every other date utility stays real.
vi.mock('@/shared/utils/dates', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/utils/dates')>()),
  formatForModel: () => 'Thursday, 19 Nov 2026, 7:42 pm',
  getTimeZone: () => 'UTC',
}));

const now = 1_700_000_000_000;
const taskSkill = parseSkillManifest({
  schemaVersion: 1,
  id: 'skill_tasks',
  name: 'Task workflow',
  description: 'Create and list tasks declaratively.',
  version: '1.0.0',
  enabled: true,
  autoLoad: true,
  capabilities: [
    {
      name: 'add',
      description: 'Add one task.',
      inputSchema: { type: 'object', properties: { title: { type: 'string' } } },
      steps: [{ tool: 'create_task', args: { title: '{{title}}' } }],
    },
  ],
});

const memorySnapshot = buildMemorySnapshot({
  entries: [{ target: 'user', key: 'timezone', value: 'Asia/Kolkata' }],
  frozenAt: now,
});

const baseInput = {
  db: {} as never,
  userId: 1,
  agentId: 'master',
  projectId: 'orbit-workspace',
  userName: 'Asha',
  agentName: 'Master Agent',
  now,
  manifests: [taskSkill],
  memorySnapshot,
  webSearchDisabled: true,
  availableToolsets: new Set(['tasks']),
};

function contract(bundle: {
  system: string;
  tiers: string[];
  snapshotId: string;
  fingerprint: string;
}) {
  return {
    tiers: bundle.tiers,
    snapshotId: bundle.snapshotId,
    fingerprint: bundle.fingerprint,
    systemLength: bundle.system.length,
    systemHash: hashChain(bundle.system),
  };
}

describe('committed prompt fixtures', () => {
  it('keeps the chat prompt contract stable', async () => {
    const { buildHermesPromptBundle } = await import('@/engine/hermes/prompt-builder');

    const bundle = await buildHermesPromptBundle({
      ...baseInput,
      verifiedResults: ['- list_tasks: ok'],
      sessionHits: [
        {
          conversationId: 7,
          messageId: 42,
          role: 'user',
          snippet: 'Pay the electricity bill tomorrow',
          createdAt: now,
          score: 2,
        },
      ],
      toolsetIds: ['tasks'],
    });

    expect(contract(bundle)).toMatchSnapshot();
  });

  it('keeps the scheduled-run prompt contract stable', async () => {
    const { buildHermesPromptBundle } = await import('@/engine/hermes/prompt-builder');

    const bundle = await buildHermesPromptBundle({
      ...baseInput,
      bundles: [
        parseSkillBundleManifest({
          schemaVersion: 1,
          id: 'bundle_tasks',
          name: 'Task bundle',
          description: 'Group declarative task skills.',
          version: '1.0.0',
          skills: ['skill_tasks'],
        }),
      ],
      toolsetIds: ['tasks', 'skills'],
    });

    expect(contract(bundle)).toMatchSnapshot();
  });
});
