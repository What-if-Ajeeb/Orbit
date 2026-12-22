import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ToolExecutionEvent } from '@/engine/chat/chat-store';
import type { AgentIdentity } from '@/engine/permissions/types';
import { secureExecuteTool } from '@/engine/permissions/executor';
import { executeDeclarativeSkill } from '@/engine/skills/executor';
import { findSkillTool } from '@/engine/skills/manifest';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import { dispatchCapabilityCall, type DispatchContext } from '@/engine/hybrid-agent/dispatcher';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'dispatch-test-uuid' }));
vi.mock('@/engine/agent-runtime/agent-settings', () => ({ newToolEventId: () => 'event-1' }));
vi.mock('@/engine/ai/tools', () => ({ agentToolRegistry: { get: () => ({ timeoutMs: 1_000 }) }, executeTool: vi.fn() }));
vi.mock('@/engine/ai/tool-registry', () => ({ toolFail: (error: string) => JSON.stringify({ ok: false, error }) }));
vi.mock('@/engine/permissions/executor', () => ({ secureExecuteTool: vi.fn() }));
vi.mock('@/engine/permissions/redact', () => ({ redactSecrets: (value: string) => value }));
vi.mock('@/engine/ai/policy', () => ({ policyEngine: { evaluatePolicyForExecution: vi.fn() } }));
vi.mock('@/engine/sandbox/adapters', () => ({ sandboxGate: vi.fn(async () => undefined) }));
vi.mock('@/engine/skills/executor', () => ({ executeDeclarativeSkill: vi.fn() }));
vi.mock('@/engine/skills/manifest', () => ({ findSkillTool: vi.fn(() => null) }));
vi.mock('@/lib/telemetry', () => ({ TelemetryStore: class {} }));
vi.mock('@/engine/hybrid-agent/audit', () => ({ recordHybridEvent: vi.fn(async () => undefined) }));

const agent: AgentIdentity = {
  id: 'master',
  name: 'Master',
  role: 'master',
  description: '',
  icon: 'sparkles',
};

let db: TestDatabase;

beforeEach(() => {
  vi.clearAllMocks();
  db = createTestDatabase();
});

function context(overrides: Partial<DispatchContext> = {}): DispatchContext {
  return {
    db,
    userId: 1,
    conversationId: 1,
    agent,
    projectId: 'workspace',
    projectLabel: 'Workspace',
    taskId: 'task-1',
    manifests: [],
    allowedTool: () => true,
    emit: vi.fn(async () => undefined),
    telemetry: { recordToolCall: vi.fn(async () => undefined) } as unknown as DispatchContext['telemetry'],
    trace: { traceId: 'trace-dispatch' },
    policyEvaluation: {
      decision: 'allow',
      ruleId: 'rule-1',
      ruleName: 'Rule 1',
      reason: 'allowed',
      sandbox: {},
      policyVersion: 'v17',
    },
    ...overrides,
  };
}

function secured(content = '{"ok":true}') {
  return {
    success: true,
    content,
    trace: 'done',
    durationMs: 2,
    permission: { requestId: 'permission-1', allowed: true, risk: 'high', category: 'file_read' },
  } as unknown as Awaited<ReturnType<typeof secureExecuteTool>>;
}

describe('hybrid dispatch boundary', () => {
  it('turns a sensitive call into an ask decision at the execution boundary', async () => {
    vi.mocked(secureExecuteTool).mockResolvedValue(secured());

    const result = await dispatchCapabilityCall(
      { toolName: 'mcp__files_read', args: { path: '/a.txt' } },
      context({ forceApproval: true })
    );

    expect(vi.mocked(secureExecuteTool).mock.calls[0][0].policy).toMatchObject({
      decision: 'ask',
      policyVersion: 'v17',
    });
    expect(result.policyDecision).toBe('ask');
    expect(result.permissionRequestId).toBe('permission-1');
    expect(result.verification.verified).toBe(true);
    expect(result.toolEvents.map((event) => event.status)).toEqual(['success']);
  });

  it('refuses to run a sensitive call as a declarative skill', async () => {
    const skillTool = {
      manifest: {
        id: 'skill_test',
        name: 'Test Skill',
        capabilities: [{ name: 'lookup', description: '', steps: [] }],
      },
      capability: { name: 'lookup', description: '', steps: [] },
    };
    vi.mocked(findSkillTool).mockReturnValueOnce(skillTool as never);

    const result = await dispatchCapabilityCall(
      { toolName: 'skill_test_lookup', args: {} },
      context({ forceApproval: true })
    );

    expect(secureExecuteTool).not.toHaveBeenCalled();
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/direct, exact approval/);
    expect(result.verification.verified).toBe(false);
  });

  it('names a skill run and keeps its internal tool id out of the event', async () => {
    vi.mocked(findSkillTool).mockReturnValueOnce({
      manifest: {
        id: 'skill_web_research',
        name: 'Web Research',
        capabilities: [
          {
            name: 'research_topic',
            description: 'Research a topic using web sources.',
            steps: [],
          },
        ],
      },
      capability: {
        name: 'research_topic',
        description: 'Research a topic using web sources.',
        steps: [],
      },
    } as never);
    vi.mocked(executeDeclarativeSkill).mockResolvedValueOnce({
      skillId: 'skill_web_research',
      capability: 'research_topic',
      input: {},
      output: { summary: 'Sources checked' },
      durationMs: 4,
      success: true,
      timestamp: 1,
    });
    const events: ToolExecutionEvent[] = [];

    const result = await dispatchCapabilityCall(
      { toolName: 'skill_web_research_research_topic', args: { topic: 'orbit' } },
      context({
        onToolEvent: (event) => {
          events.push({ ...event });
        },
      })
    );

    const running = events.find((event) => event.status === 'running');
    expect(running).toMatchObject({
      summary: 'Using “Web Research”',
      skill: {
        id: 'skill_web_research',
        name: 'Web Research',
        description: 'Research a topic using web sources.',
        capability: 'research_topic',
      },
    });
    expect(running?.summary).not.toContain('skill_web_research_research_topic');
    expect(running?.detail).not.toContain('skill_web_research_research_topic');
    expect(JSON.stringify(running?.skill)).not.toContain('skill_web_research_research_topic');
    expect(result.toolEvents[0]).toMatchObject({
      status: 'success',
      summary: '“Web Research” finished',
    });
  });

  it('emits artifact-specific progress without persisting artifact content', async () => {
    vi.mocked(secureExecuteTool).mockResolvedValue(secured());
    const events: ToolExecutionEvent[] = [];

    await dispatchCapabilityCall(
      {
        toolName: 'artifact_create',
        args: {
          title: 'Launch plan',
          type: 'html',
          content: 'const secret = "never show this";',
        },
      },
      context({
        onToolEvent: (event) => {
          events.push({ ...event });
        },
      })
    );

    expect(events[0]).toMatchObject({
      status: 'running',
      summary: 'Creating “Launch plan”',
    });
    expect(events[0].detail).toContain('Page');
    expect(JSON.stringify(events)).not.toContain('never show this');
  });

  it('denies capabilities that are not enabled for the agent', async () => {
    const result = await dispatchCapabilityCall(
      { toolName: 'memory_remember', args: { key: 'a', value: 'b' } },
      context({ allowedTool: () => false })
    );

    expect(secureExecuteTool).not.toHaveBeenCalled();
    expect(result.policyDecision).toBe('deny');
    expect(result.success).toBe(false);
    expect(result.toolEvents.map((event) => event.status)).toEqual(['denied']);
  });
});
