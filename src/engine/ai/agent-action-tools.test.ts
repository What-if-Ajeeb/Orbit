import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { agentToolRegistry } from '@/engine/ai/tool-registry';
import { AGENT_ACTION_PROPOSE_TOOL } from '@/engine/ai/agent-action-tools';
import { CALENDAR_TOOLS } from '@/engine/ai/calendar-tools';
import { classifyToolAction } from '@/engine/permissions/classifier';
import { permissionManager } from '@/engine/permissions/manager';
import { policyEngine } from '@/engine/ai/policy';
import { getAgentAction, parseAgentActionRef } from '@/engine/agent-actions/service';
import { meetingProposalCall, parseMeetingIntent } from '@/engine/hybrid-agent/meeting-actions';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import type { AgentIdentity } from '@/engine/permissions/types';

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('expo-secure-store', () => ({
  default: {
    getItemAsync: vi.fn(async () => null),
    setItemAsync: vi.fn(async () => null),
  },
}));

vi.mock('@/engine/permissions/manager', () => ({
  permissionManager: {
    getState: () => ({ queue: [] }),
    subscribe: () => () => undefined,
    recordActivity: vi.fn(),
    recordAudit: vi.fn(),
  },
}));

vi.mock('@/engine/permissions/executor', () => ({
  secureExecuteTool: vi.fn(),
}));

const AGENT: AgentIdentity = {
  id: 'master',
  name: 'Master',
  role: 'master',
  description: 'Local workspace agent',
  icon: 'sparkles',
};

describe('agent action proposal tool', () => {
  let db: TestDatabase;

  beforeEach(async () => {
    db = createTestDatabase();
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS agent_actions (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        conversation_id INTEGER,
        agent_id TEXT NOT NULL,
        agent_name TEXT NOT NULL,
        kind TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        target TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL DEFAULT '{}',
        tool_args TEXT NOT NULL DEFAULT '{}',
        fingerprint TEXT NOT NULL,
        permission_request_id TEXT,
        risk TEXT NOT NULL DEFAULT 'medium',
        category TEXT NOT NULL DEFAULT 'background_automation',
        approval_fingerprint TEXT,
        approved_at INTEGER,
        result TEXT,
        error TEXT,
        trace TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_agent_actions_user_updated
        ON agent_actions (user_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_actions_conversation
        ON agent_actions (user_id, conversation_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_actions_status
        ON agent_actions (user_id, status);
    `);
    await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 1, 'Test');
    await db.runAsync(
      'INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      1,
      1,
      'Chat',
      1,
      1
    );

    const calendarCreate = CALENDAR_TOOLS.find((tool) => tool.definition.name === 'calendar_create');
    expect(calendarCreate).toBeTruthy();

    agentToolRegistry.register(calendarCreate!, { replace: true });
    agentToolRegistry.register(AGENT_ACTION_PROPOSE_TOOL, { replace: true });
  });

  afterEach(() => {
    db.close();
  });

  it('creates a local draft meeting card without a permission detour', async () => {
    const meeting = parseMeetingIntent('Kal shaam 5 baje meeting add karo', Date.now());

    expect(meeting).not.toBeNull();

    const result = await agentToolRegistry.execute(
      { db, userId: 1, conversationId: 1, agent: AGENT },
      'agent_action_propose',
      JSON.stringify(meetingProposalCall(meeting!).args)
    );

    expect(result).toBeTruthy();
    expect(typeof result.content).toBe('string');
    expect(result.trace).not.toBe('');

    const parsed = JSON.parse(result.content) as {
      ok?: boolean;
      actionId?: string;
      status?: string;
    };

    expect(parsed.ok).toBe(true);
    expect(parsed.status).toBe('draft');
    const actionId = String(parsed.actionId ?? '');
    expect(actionId).toMatch(/^action_\d+_[A-Za-z0-9_-]{4,}$/);
    expect(result.trace).toContain(`Action card ready · ${actionId}`);
    expect(parseAgentActionRef(result.trace)).toBe(actionId);

    const action = await getAgentAction(db, actionId);

    expect(action).not.toBeNull();
    expect(action?.userId).toBe(1);
    expect(action?.kind).toBe('calendar');
    expect(action?.status).toBe('draft');

    const policy = policyEngine.evaluatePolicyForExecution('agent_action_propose', {
      kind: 'calendar',
      payload: { title: meeting?.title },
    });

    expect(policy.decision).toBe('allow');
    expect(policy.ruleId).toBe('policy.agent.action.prepare');

    const classified = classifyToolAction({
      toolName: 'agent_action_propose',
      args: { kind: 'calendar', payload: { title: meeting?.title } },
      agent: AGENT,
      projectId: 'orbit-agent-actions',
      projectLabel: 'Agent actions',
      devices: [],
      policyVersion: policy.policyVersion,
      accountKey: '',
    });

    expect(classified.risk).toBe('low');
    expect(classified.autoApprove).toBe(true);
    expect(permissionManager.getState()).toBeTruthy();
  });
});
