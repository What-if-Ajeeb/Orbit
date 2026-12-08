import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentIdentity } from '@/engine/permissions/types';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import { DELEGATE_TASK_TOOL, parseDelegateTaskArgs } from '@/engine/subagents/delegate-tool';
import { runSubagentTask } from '@/engine/subagents/runtime';

vi.mock('@/engine/subagents/runtime', () => ({ runSubagentTask: vi.fn() }));

const MASTER_AGENT: AgentIdentity = {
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
  db.raw.prepare('INSERT INTO users (id, name) VALUES (?, ?)').run(1, 'Asha');
});

afterEach(() => {
  db?.close();
});

describe('delegate_task tool', () => {
  it('validates the model-facing shape before creating a child', () => {
    expect(parseDelegateTaskArgs({})).toEqual({ error: 'subagent_id is required.' });
    expect(
      parseDelegateTaskArgs({ subagent_id: 'subagent_research', instruction: 'Find X' })
    ).toEqual({ error: 'requested_tools must contain at least one explicit tool name.' });
    expect(
      parseDelegateTaskArgs({
        subagent_id: 'subagent_research',
        instruction: 'Find X',
        requested_tools: ['search', 'search'],
      })
    ).toEqual({ error: 'requested_tools cannot contain duplicates.' });
  });

  it('refuses nested delegation from a subagent identity', async () => {
    const result = await DELEGATE_TASK_TOOL.execute(
      {
        db,
        userId: 1,
        agent: { ...MASTER_AGENT, id: 'subagent_research' },
      },
      {
        subagent_id: 'subagent_research',
        instruction: 'Do the work',
        requested_tools: ['search'],
      }
    );

    expect(result.content).toContain('cannot delegate');
    expect(runSubagentTask).not.toHaveBeenCalled();
  });

  it('returns the child outcome with its verification status', async () => {
    vi.mocked(runSubagentTask).mockResolvedValue({
      reply: 'Research complete.',
      traces: ['searched'],
      artifacts: [],
      toolEvents: [],
      mode: 'ai',
      taskId: 'agent_task_child',
      status: 'completed',
      verification: {
        verified: true,
        status: 'verified',
        reason: 'tool confirmed success',
        evidence: {},
      },
      subagentTaskId: 'subtask_1',
      agentTaskId: 'agent_task_child',
    } as never);

    const result = await DELEGATE_TASK_TOOL.execute(
      { db, userId: 1, agent: MASTER_AGENT },
      {
        subagent_id: 'subagent_research',
        instruction: 'Find the latest launch notes.',
        requested_tools: ['search'],
      }
    );

    expect(runSubagentTask).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        userId: 1,
        userName: 'Asha',
        subagentId: 'subagent_research',
        instruction: 'Find the latest launch notes.',
        requestedTools: ['search'],
      })
    );
    expect(result.content).toContain('"verified":true');
    expect(result.trace).toContain('Delegated to subagent_research');
  });
});
