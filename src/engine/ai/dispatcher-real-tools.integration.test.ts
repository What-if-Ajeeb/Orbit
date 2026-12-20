import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TASK_TOOLS } from '@/engine/ai/task-tools';
import { agentToolRegistry } from '@/engine/ai/tool-registry';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { permissionManager } from '@/engine/permissions/manager';
import type { AgentIdentity } from '@/engine/permissions/types';
import { TelemetryStore } from '@/lib/telemetry';
import { openTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import { dispatchCapabilityCall, type DispatchContext } from '@/engine/hybrid-agent/dispatcher';

vi.mock('react-native', () => ({
  Platform: {
    OS: 'android',
    select: (options: Record<string, unknown>) => options.android,
  },
  PermissionsAndroid: {
    PERMISSIONS: {},
    RESULTS: { GRANTED: 'granted' },
    check: vi.fn(async () => true),
    request: vi.fn(async () => 'granted'),
  },
}));
vi.mock('expo-crypto', () => ({
  randomUUID: () => `uuid-${Math.random().toString(36).slice(2, 10)}`,
}));
vi.mock('expo-constants', () => ({ default: { executionEnvironment: 'storeClient' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => null),
  deleteItemAsync: vi.fn(async () => null),
}));
vi.mock('expo-file-system', () => ({}));
vi.mock('expo-auth-session', () => ({ makeRedirectUri: () => 'orbit://oauth' }));
vi.mock('@/engine/plugins/platform', () => ({ getPluginPlatform: () => ({}) }));
vi.mock('@/engine/plugins/demand-runtime', () => ({ getSmartPluginInstaller: () => ({}) }));
vi.mock('@/engine/permissions/devices', () => ({ listPairedDevices: vi.fn(async () => []) }));
vi.mock('@/platform/connections/identity', () => ({ connectionAccountKey: vi.fn(async () => null) }));
// The native Android sandbox transport cannot resolve in Node (Metro-only
// platform extension). The gate is exercised by sandbox tests and the Rust
// core suite; this integration test covers dispatch, permissions and storage.
vi.mock('@/engine/sandbox/adapters', () => ({ sandboxGate: async () => undefined }));

const AGENT: AgentIdentity = {
  id: 'master',
  name: 'Master',
  role: 'master',
  description: 'Local workspace agent',
  icon: 'sparkles',
};

/**
 * Executes real built-in tools through the real dispatch surface: policy
 * evaluation, the permission executor, the registry handler and the audit /
 * telemetry writes. Only the AI model is absent, so this isolates "can this
 * tool actually execute correctly" from "did the model choose it".
 */
describe('dispatcher: real tool execution', () => {
  let db: TestDatabase;
  let telemetry: TelemetryStore;

  beforeEach(async () => {
    db = openTestDatabase();
    // The preferred pattern: real migrations instead of a hand-copied schema.
    await migrateDbIfNeeded(db);
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      1,
      'Test user',
      'test@example.com',
      'hash',
      'salt',
      Date.now()
    );
    await db.runAsync(
      'INSERT INTO conversations (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      1,
      1,
      'Chat',
      1,
      1
    );

    for (const tool of TASK_TOOLS) {
      agentToolRegistry.register(tool, { replace: true });
    }

    permissionManager.attach(db);
    telemetry = new TelemetryStore(db);
  });

  afterEach(() => {
    db.close();
  });

  function context(overrides: Partial<DispatchContext> = {}): DispatchContext {
    return {
      db,
      userId: 1,
      conversationId: 1,
      agent: AGENT,
      projectId: 'orbit-workspace',
      projectLabel: 'Orbit workspace',
      taskId: 'agent_task_integration',
      manifests: [],
      allowedTool: () => true,
      emit: vi.fn(async () => undefined),
      telemetry,
      trace: { traceId: 'trace_integration' },
      ...overrides,
    };
  }

  it('runs create -> list -> complete as one multi-step workflow with real rows', async () => {
    const created = await dispatchCapabilityCall(
      { toolName: 'create_task', args: { title: 'Integration task' } },
      context()
    );

    expect(created.success).toBe(true);
    expect(created.policyDecision).toBe('allow');
    expect(created.toolEvents.map((event) => event.status)).toEqual(['success']);

    const createdPayload = JSON.parse(created.content) as {
      ok: boolean;
      task: { id: number; status: string };
    };
    expect(createdPayload.ok).toBe(true);
    expect(createdPayload.task.status).toBe('open');

    const rows = await db.getAllAsync<{ id: number; title: string }>(
      'SELECT id, title FROM tasks WHERE user_id = 1'
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Integration task');

    const listed = await dispatchCapabilityCall({ toolName: 'list_tasks', args: {} }, context());
    expect(listed.success, listed.error || listed.content).toBe(true);
    expect((JSON.parse(listed.content) as { count: number }).count).toBe(1);

    const completed = await dispatchCapabilityCall(
      { toolName: 'complete_task', args: { task_id: createdPayload.task.id } },
      context()
    );
    expect(completed.success).toBe(true);

    const row = await db.getFirstAsync<{ status: string }>(
      'SELECT status FROM tasks WHERE id = ?',
      createdPayload.task.id
    );
    expect(row?.status).toBe('done');

    // The result envelope is what the agent loop feeds back to the model.
    expect(JSON.parse(completed.content)).toMatchObject({ ok: true });
    expect(completed.verification).toBeDefined();
  });

  it('denies a tool the agent may not call and never touches the database', async () => {
    const denied = await dispatchCapabilityCall(
      { toolName: 'create_task', args: { title: 'Blocked' } },
      context({ allowedTool: () => false })
    );

    expect(denied.success).toBe(false);
    expect(JSON.parse(denied.content)).toMatchObject({ ok: false });
    expect(await db.getAllAsync('SELECT id FROM tasks')).toHaveLength(0);
  });

  it('returns an actionable error for invalid arguments instead of claiming success', async () => {
    const failed = await dispatchCapabilityCall(
      { toolName: 'create_task', args: {} },
      context()
    );

    // `success` means the handler executed; the tool envelope carries the
    // outcome and verification judges it. A bad argument must surface as a
    // structured failure, never as a silent empty result.
    expect(JSON.parse(failed.content)).toMatchObject({ ok: false });
    expect(failed.content).toContain('Missing required argument: title');
  });
});
