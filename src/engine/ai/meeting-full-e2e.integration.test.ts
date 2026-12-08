import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AGENT_ACTION_PROPOSE_TOOL } from '@/engine/ai/agent-action-tools';
import { CALENDAR_TOOLS } from '@/engine/ai/calendar-tools';
import { agentToolRegistry } from '@/engine/ai/tool-registry';
import {
  confirmAndExecuteAction,
  createAgentAction,
  getAgentAction,
} from '@/engine/agent-actions/service';
import { secureExecuteTool } from '@/engine/permissions/executor';
import { permissionManager } from '@/engine/permissions/manager';
import { PermissionStore } from '@/engine/permissions/store';
import type { AgentIdentity } from '@/engine/permissions/types';
import { policyEngine } from '@/engine/ai/policy';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import { meetingProposalCall, parseMeetingIntent } from '@/engine/hybrid-agent/meeting-actions';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  PermissionsAndroid: {
    PERMISSIONS: {},
    RESULTS: { GRANTED: 'granted' },
    check: vi.fn(async () => true),
    request: vi.fn(async () => 'granted'),
  },
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => `u${Math.random().toString(36).slice(2, 10)}` }));
vi.mock('expo-secure-store', () => ({
  default: {
    getItemAsync: vi.fn(async () => null),
    setItemAsync: vi.fn(async () => null),
  },
}));
vi.mock('@/engine/permissions/devices', () => ({ listPairedDevices: vi.fn(async () => []) }));
vi.mock('@/platform/connections/identity', () => ({ connectionAccountKey: vi.fn(async () => null) }));

const AGENT: AgentIdentity = {
  id: 'master',
  name: 'Master',
  role: 'master',
  description: 'Local workspace agent',
  icon: 'sparkles',
};

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS calendar_events (
    id TEXT PRIMARY KEY NOT NULL,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    notes TEXT,
    location TEXT,
    start_at INTEGER NOT NULL,
    end_at INTEGER NOT NULL,
    all_day INTEGER NOT NULL DEFAULT 0,
    timezone TEXT NOT NULL,
    remind_minutes INTEGER,
    notification_id TEXT,
    rrule TEXT,
    source TEXT NOT NULL DEFAULT 'orbit',
    external_uid TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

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
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS permission_requests (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    agent_role TEXT NOT NULL,
    category TEXT NOT NULL,
    risk TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    project_id TEXT NOT NULL,
    project_label TEXT NOT NULL,
    conversation_id INTEGER,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    actions TEXT NOT NULL,
    target TEXT NOT NULL,
    reason TEXT NOT NULL,
    command_preview TEXT,
    scope_key TEXT NOT NULL,
    resource_key TEXT NOT NULL DEFAULT '',
    fingerprint TEXT NOT NULL DEFAULT '',
    fresh_confirmation INTEGER NOT NULL DEFAULT 0,
    reversible INTEGER NOT NULL DEFAULT 1,
    external INTEGER NOT NULL DEFAULT 0,
    allow_always INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    resolution TEXT,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    resolved_at INTEGER,
    metadata TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS permission_grants (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    request_id TEXT,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    category TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    resource_key TEXT NOT NULL DEFAULT '',
    fingerprint TEXT NOT NULL DEFAULT '',
    project_id TEXT NOT NULL,
    project_label TEXT NOT NULL,
    scope TEXT NOT NULL,
    session_id TEXT NOT NULL DEFAULT '',
    choice TEXT NOT NULL DEFAULT 'always_allow',
    narrow INTEGER NOT NULL DEFAULT 1,
    risk TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER,
    last_used_at INTEGER,
    use_count INTEGER NOT NULL DEFAULT 0,
    max_uses INTEGER,
    revoked_at INTEGER,
    status TEXT NOT NULL DEFAULT 'active'
  );

  CREATE TABLE IF NOT EXISTS permission_denials (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    agent_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    category TEXT NOT NULL,
    project_id TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    resource_key TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL DEFAULT 'never_allow',
    created_at INTEGER NOT NULL,
    revoked_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS permission_preferences (
    user_id INTEGER NOT NULL,
    agent_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    category TEXT NOT NULL,
    project_id TEXT NOT NULL,
    scope_key TEXT NOT NULL,
    resource_key TEXT NOT NULL DEFAULT '',
    choice TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    revoked_at INTEGER,
    PRIMARY KEY (user_id, agent_id, tool_name, category, project_id, scope_key, resource_key)
  );

  CREATE TABLE IF NOT EXISTS permission_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    request_id TEXT,
    grant_id TEXT,
    agent_id TEXT,
    event TEXT NOT NULL,
    category TEXT,
    risk TEXT,
    tool_name TEXT,
    project_id TEXT,
    detail TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS paired_devices (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    platform TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'paired',
    capabilities TEXT NOT NULL,
    paired_at INTEGER NOT NULL,
    last_seen_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS permission_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS active_operations (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    conversation_id INTEGER,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    status TEXT NOT NULL,
    cancellable INTEGER NOT NULL DEFAULT 0,
    external INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    finished_at INTEGER,
    detail TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS agent_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    conversation_id INTEGER,
    agent_id TEXT,
    tool_name TEXT,
    action TEXT NOT NULL,
    resource_key TEXT,
    resource_label TEXT,
    category TEXT,
    risk TEXT,
    reversible INTEGER,
    external INTEGER,
    status TEXT NOT NULL,
    error TEXT,
    metadata TEXT,
    created_at INTEGER NOT NULL
  );
`;

describe('meeting end to end: propose -> approve -> calendar event', () => {
  let db: TestDatabase;
  let unsubscribe: (() => void) | null = null;

  beforeEach(async () => {
    db = createTestDatabase();
    await db.execAsync(SCHEMA);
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
    agentToolRegistry.register(calendarCreate!, { replace: true });
    agentToolRegistry.register(AGENT_ACTION_PROPOSE_TOOL, { replace: true });
    permissionManager.attach(db);
  });

  afterEach(() => {
    unsubscribe?.();
    unsubscribe = null;
    db.close();
  });

  it('turns "Kal shaam 5 baje meeting add karo" into a real calendar row', async () => {
    const meeting = parseMeetingIntent('Kal shaam 5 baje meeting add karo', Date.now());
    expect(meeting).not.toBeNull();

    const args = meetingProposalCall(meeting!).args;
    const policy = policyEngine.evaluatePolicyForExecution('agent_action_propose', args);

    const secured = await secureExecuteTool({
      db,
      userId: 1,
      agent: AGENT,
      conversationId: 1,
      projectId: 'orbit-workspace',
      projectLabel: 'Orbit workspace',
      toolName: 'agent_action_propose',
      rawArguments: JSON.stringify(args),
      policy: {
        decision: policy.decision,
        ruleId: policy.ruleId,
        reason: policy.reason,
        ...(policy.sandbox ? { sandbox: policy.sandbox } : {}),
        ...(policy.policyVersion ? { policyVersion: policy.policyVersion } : {}),
      },
      execute: (signal) =>
        agentToolRegistry.execute(
          { db, userId: 1, conversationId: 1, agent: AGENT, signal },
          'agent_action_propose',
          JSON.stringify(args)
        ),
    });

    if (!secured.success) {
      throw new Error(`propose failed: ${secured.errorCode} ${secured.error}`);
    }

    const actionId = /action_[0-9]{10,}_[A-Za-z0-9_-]{4,}/.exec(secured.trace)?.[0];
    expect(actionId).toBeTruthy();

    const draft = await getAgentAction(db, actionId!);
    expect(draft?.status).toBe('draft');

    // The global approval dialog resolves the pending permission request.
    unsubscribe = permissionManager.subscribe(() => {
      for (const request of permissionManager.getPendingForUser(1)) {
        void permissionManager.resolveRequest(request.id, 'allow_once', 1);
      }
    });

    const execution = await confirmAndExecuteAction(db, actionId!, 1);

    if (!execution.success) {
      throw new Error(`confirm failed: ${execution.errorCode} ${execution.error}`);
    }

    const rows = await db.getAllAsync<{ id: string; title: string; start_at: number }>(
      'SELECT id, title, start_at FROM calendar_events WHERE user_id = 1'
    );
    console.log('calendar_events =>', JSON.stringify(rows));
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Meeting');

    const done = await getAgentAction(db, actionId!);
    console.log('action status =>', done?.status, 'result =>', done?.result);
    expect(done?.status).toBe('completed');
  }, 30_000);

  it('creates a draft card for a plain createAgentAction call', async () => {
    const record = await createAgentAction(db, {
      id: 'action_1700000000000_abc12345',
      userId: 1,
      conversationId: 1,
      agent: AGENT,
      kind: 'calendar',
      payload: { title: 'Meeting', start: '2026-12-06T12:00:00.000Z', end: '2026-12-06T13:00:00.000Z' },
    });
    expect(record.status).toBe('draft');
    expect(record.toolName).toBe('calendar_create');
    expect(new PermissionStore(db)).toBeTruthy();
  });

  // The grant row is what lets "Allow always" survive past the dialog. Its
  // INSERT used to declare a different number of columns than placeholders, so
  // every grant write failed and the approval flow never completed.
  it('persists a scoped grant written by the approval dialog', async () => {
    const store = new PermissionStore(db);

    await store.insertGrant({
      id: 'grant-1',
      userId: 1,
      requestId: null,
      agentId: 'master',
      agentName: 'Master',
      toolName: 'calendar_create',
      category: 'database_operations',
      scopeKey: 'calendar_create:orbit-workspace',
      resourceKey: 'cal_1',
      fingerprint: 'fp-1',
      projectId: 'orbit-workspace',
      projectLabel: 'Orbit workspace',
      scope: 'persistent',
      sessionId: 'session_1',
      choice: 'always_allow',
      narrow: true,
      risk: 'low',
      title: 'Create event',
      createdAt: Date.now(),
      expiresAt: null,
      lastUsedAt: null,
      useCount: 0,
      maxUses: null,
      revokedAt: null,
      status: 'active',
    });

    const found = await store.getGrant('grant-1');

    expect(found).not.toBeNull();
    expect(found?.toolName).toBe('calendar_create');
    expect(found?.choice).toBe('always_allow');
  });
});
