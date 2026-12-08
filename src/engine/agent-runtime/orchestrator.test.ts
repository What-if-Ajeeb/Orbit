import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseAgentActionRef } from '@/engine/agent-actions/service';
import { requestCompletion } from '@/engine/ai/providers';
import type { AiSettings } from '@/engine/ai/settings';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import { AgentTurnCancelledError, runAgentTurn } from '@/engine/agent-runtime/orchestrator';
import { getAgentTask } from '@/engine/agent-runtime/task-manager';

const mocks = vi.hoisted(() => {
  const config = {
    userId: 1,
    agentId: 'master',
    instructions: '',
    memory: '',
    toolAccessMode: 'all' as const,
    allowedTools: ['memory_remember'],
    createdAt: 0,
    updatedAt: 0,
  };

  return {
    config,
    aiConfigured: { value: false },
    secureExecuteTool: vi.fn(),
    registry: {
      get: (name: string) => ({ definition: { name }, timeoutMs: 1_000 }),
      descriptors: () => [
        { definition: { name: 'memory_remember' }, meta: {} },
        { definition: { name: 'agent_action_propose' }, meta: { source: 'builtin' } },
      ],
      definitions: () => [],
      register: () => undefined,
    },
    routeDeterministically: vi.fn<() => unknown>(() => ({
      kind: 'handled' as const,
      calls: [{ toolName: 'memory_remember', args: { key: 'fact', value: 'remembered' } }],
      reply: '',
      traces: [],
    })),
    noop: vi.fn(async () => undefined),
  };
});

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('expo-crypto', () => ({ randomUUID: () => `uuid-${Math.random().toString(36).slice(2)}` }));

vi.mock('@/engine/agent-runtime/agent-settings', () => ({
  defaultAgentConfig: () => mocks.config,
  loadAgentConfig: async () => mocks.config,
  isToolAllowedForAgent: () => true,
  filterAllowedTools: (definitions: unknown[]) => definitions,
  newToolEventId: () => 'event-1',
  saveAgentConfig: async () => undefined,
}));
vi.mock('@/engine/ai/artifact-tools', () => ({ parseArtifactToolRef: () => null }));
vi.mock('@/engine/ai/local-agent', () => ({ runLocalAgent: vi.fn() }));
vi.mock('@/engine/ai/prompt', () => ({ buildSystemPrompt: () => 'system prompt' }));
vi.mock('@/engine/ai/providers', () => ({ requestCompletion: vi.fn() }));
vi.mock('@/engine/ai/settings', () => ({
  isAiConfigured: () => mocks.aiConfigured.value,
  PROVIDER_PRESETS: {},
}));
vi.mock('@/engine/ai/tools', () => ({
  agentToolRegistry: mocks.registry,
  executeTool: vi.fn(),
  listAgentTools: () => [],
}));
vi.mock('@/engine/ai/tool-registry', () => ({
  agentToolRegistry: mocks.registry,
  toolFail: (message: string) => JSON.stringify({ ok: false, error: message }),
}));
vi.mock('@/engine/buddy/store', () => ({ getActiveBuddy: async () => null }));
vi.mock('@/engine/harness/cordis-tools', () => ({ buildCordisTools: () => [] }));
vi.mock('@/engine/agent-runtime/events', () => ({
  EventStore: class {
    appendEvent = mocks.noop;
  },
}));
vi.mock('@/engine/agent-runtime/hook-engine', () => ({
  HookEngine: class {
    executeHook = mocks.noop;
  },
}));
vi.mock('@/engine/memory/store', () => ({
  MemoryStore: class {
    importLegacyMemory = vi.fn(async () => false);
  },
}));
vi.mock('@/engine/memory/prompt', () => ({ buildMemoryPromptSection: async () => '' }));
vi.mock('@/engine/mcp/registry', () => ({ ensureMcpTools: mocks.noop }));
vi.mock('@/engine/ai/policy', () => ({
  policyEngine: {
    evaluate: () => ({ decision: 'allow', ruleId: 'test', reason: 'allowed', ruleName: 'test', sandbox: {} }),
    evaluatePolicyForExecution: () => ({
      decision: 'allow',
      ruleId: 'test',
      reason: 'allowed',
      ruleName: 'test',
      sandbox: {},
      policyVersion: 'test-policy',
    }),
  },
}));
vi.mock('@/engine/permissions/agents', () => ({
  MASTER_AGENT: { id: 'master', name: 'Master', description: '' },
}));
vi.mock('@/engine/permissions/executor', () => ({ secureExecuteTool: mocks.secureExecuteTool }));
vi.mock('@/engine/permissions/redact', () => ({ redactSecrets: (value: string) => value }));
vi.mock('@/engine/sandbox/adapters', () => ({ sandboxGate: mocks.noop }));
vi.mock('@/engine/skills/skills', () => ({
  ensureBuiltinSkills: mocks.noop,
  registerDeclarativeSkillTools: async () => [],
  WEB_SEARCH_TOOL_NAME: 'skill_web_search_search_web',
}));
vi.mock('@/engine/skills/executor', () => ({ executeDeclarativeSkill: vi.fn() }));
vi.mock('@/engine/skills/manifest', () => ({ findSkillTool: () => null }));
vi.mock('@/lib/telemetry', () => ({
  TelemetryStore: class {
    recordToolCall = mocks.noop;
  },
}));
vi.mock('@/engine/agent-runtime/capability-router', () => ({ routeDeterministically: mocks.routeDeterministically }));

let db: TestDatabase;

const turnInput = () => ({
  db,
  userId: 1,
  userName: 'Asha',
  history: [{ role: 'user' as const, content: 'Remember the backup code.' }],
  settings: {
    provider: 'ollama',
    mode: 'local',
    baseUrl: '',
    model: '',
    apiKey: '',
    webSearch: false,
  } satisfies AiSettings,
  conversationId: 7,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.aiConfigured.value = false;
  mocks.routeDeterministically.mockReturnValue({
    kind: 'handled',
    calls: [{ toolName: 'memory_remember', args: { key: 'fact', value: 'remembered' } }],
    reply: '',
    traces: [],
  });
  mocks.secureExecuteTool.mockResolvedValue({
    success: true,
    content: '{"ok":true}',
    trace: 'remembered',
    durationMs: 4,
  });
});

afterEach(() => {
  db?.close();
});

describe('orchestrator completion rules', () => {
  it('completes only after a canonical verified tool envelope', async () => {
    db = createTestDatabase();

    const result = await runAgentTurn(turnInput());
    const task = await getAgentTask(db, result.taskId);

    expect(result.status).toBe('completed');
    expect(result.verification.verified).toBe(true);
    expect(task?.status).toBe('completed');
  });

  it('prepares a deterministic meeting card without calling a model', async () => {
    db = createTestDatabase();
    mocks.routeDeterministically.mockReturnValue({ kind: 'needs_ai', notes: [] });
    mocks.secureExecuteTool.mockResolvedValue({
      success: true,
      content: JSON.stringify({
        ok: true,
        actionId: 'action_1764900000000_abcd1234',
        status: 'draft',
        title: 'Create event Meeting',
        target: 'Meeting',
      }),
      trace: 'Action card ready · action_1764900000000_abcd1234',
      durationMs: 4,
    });

    const result = await runAgentTurn({
      ...turnInput(),
      history: [{ role: 'user', content: 'Kal shaam 5 baje meeting add karo' }],
    });
    const task = await getAgentTask(db, result.taskId);

    expect(requestCompletion).not.toHaveBeenCalled();
    expect(result.mode).toBe('system');
    expect(result.reply).toContain('Add to Calendar');
    expect(result.verification.status).toBe('conversational');
    expect(result.verification.verified).toBe(false);
    expect(task?.status).toBe('completed');
    expect(result.toolEvents).toHaveLength(1);
    expect(parseAgentActionRef(result.toolEvents[0]?.detail ?? '')).toBe(
      'action_1764900000000_abcd1234'
    );
    expect(mocks.secureExecuteTool).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'agent_action_propose',
        rawArguments: expect.stringContaining('"kind":"calendar"'),
      })
    );

    const args = JSON.parse(
      (mocks.secureExecuteTool.mock.calls[0]?.[0] as { rawArguments: string }).rawArguments
    ) as { kind: string; payload: { title: string; start: string } };

    expect(args.kind).toBe('calendar');
    expect(args.payload.title).toBe('Meeting');
    expect(new Date(args.payload.start).getHours()).toBe(17);
  });

  it('never claims completion for an unverified tool result', async () => {
    db = createTestDatabase();
    mocks.secureExecuteTool.mockResolvedValue({
      success: true,
      content: '{"ok":false,"error":"partial"}',
      trace: '',
      durationMs: 4,
    });

    const result = await runAgentTurn(turnInput());
    const task = await getAgentTask(db, result.taskId);

    // A definitive `{ ok: false }` envelope is a failed verification, not an
    // uncertain one: the canonical state is FAILED (legacy `failed`).
    expect(result.status).toBe('failed');
    expect(result.verification.verified).toBe(false);
    expect(result.verification.status).toBe('failed');
    expect(task?.status).toBe('failed');
  });

  it('keeps the durable task in review when cancellation follows a successful action', async () => {
    db = createTestDatabase();
    mocks.routeDeterministically.mockReturnValue({
      kind: 'handled',
      calls: [
        { toolName: 'memory_remember', args: { key: 'fact', value: 'remembered' } },
        { toolName: 'memory_remember', args: { key: 'fact2', value: 'second' } },
      ],
      reply: '',
      traces: [],
    });
    mocks.secureExecuteTool
      .mockResolvedValueOnce({
        success: true,
        content: '{"ok":true}',
        trace: 'remembered',
        durationMs: 4,
      })
      .mockRejectedValueOnce(new Error('Operation cancelled.'));

    let thrown: unknown = null;
    try {
      await runAgentTurn(turnInput());
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AgentTurnCancelledError);
    const task = await getAgentTask(db, (thrown as AgentTurnCancelledError).taskId);
    expect(task?.status).toBe('needs_review');
    expect(task?.verification?.status).toBe('uncertain');
    expect(task?.verification?.verified).toBe(false);
    expect(task?.verification?.evidence).toMatchObject({ interrupted: true });
  });

  it('marks a task cancelled when the user stops it before any action completes', async () => {
    db = createTestDatabase();
    mocks.secureExecuteTool.mockRejectedValue(new Error('Operation cancelled.'));

    let thrown: unknown = null;
    try {
      await runAgentTurn(turnInput());
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(AgentTurnCancelledError);
    const task = await getAgentTask(db, (thrown as AgentTurnCancelledError).taskId);
    expect(task?.status).toBe('cancelled');
    expect(task?.verification?.verified).toBe(false);
  });

  it('defers small talk to the system path even when AI is configured', async () => {
    db = createTestDatabase();
    mocks.aiConfigured.value = true;
    mocks.routeDeterministically.mockReturnValue({ kind: 'needs_ai', notes: [] });

    const result = await runAgentTurn({
      ...turnInput(),
      history: [{ role: 'user', content: 'namaste' }],
    });

    expect(requestCompletion).not.toHaveBeenCalled();
    expect(result.mode).toBe('system');
    expect(result.reply).toContain('Namaste');
    expect(result.status).toBe('completed');
  });
});
