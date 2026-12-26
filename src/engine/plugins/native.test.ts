import type { SQLiteDatabase } from 'expo-sqlite';
import { describe, expect, it, vi } from 'vitest';

import { agentToolRegistry } from '@/engine/ai/tool-registry';
import {
  CORE_PLUGIN_MANIFESTS,
  DIAGNOSTICS_MANIFEST,
} from '@/engine/plugins/builtins';
import { validateManifest } from '@/engine/plugins/manifest';
import {
  AGENT_PLUGIN_ID,
  MEMORY_PLUGIN_ID,
  NATIVE_PLUGIN_DEFINITIONS,
  NATIVE_PLUGIN_MANIFESTS,
  registerNativePluginImplementations,
  WEB_RESEARCH_PLUGIN_ID,
} from '@/engine/plugins/native/index';
import { createHarness } from '@/engine/plugins/__tests__/helpers';
import { createNativeHarness } from '@/engine/plugins/__tests__/native-harness';
import { createTestDatabase } from '@/testing/node-sqlite';

const sandboxMocks = vi.hoisted(() => ({
  body: 'alpha',
  validateNetwork: vi.fn(async (url: string) => ({ ok: true, normalizedUrl: url })),
  requestOperationApproval: vi.fn(async () => ({ id: 'approval' })),
  fetchUrl: vi.fn(async () => ({
    url: 'https://example.com/page',
    status: 200,
    headers: { 'content-type': 'text/plain' },
    body: sandboxMocks.body,
  })),
}));

vi.mock('@/engine/sandbox/manager', () => ({
  getMobileSandboxManager: () => ({
    initialize: vi.fn(async () => undefined),
    validateNetwork: sandboxMocks.validateNetwork,
    requestOperationApproval: sandboxMocks.requestOperationApproval,
    fetchUrl: sandboxMocks.fetchUrl,
  }),
}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-native-test' }));
vi.mock('@/engine/safety/trash', () => ({
  SafetyTrash: class {
    list(): Promise<unknown[]> {
      return Promise.resolve([]);
    }
  },
}));
vi.mock('expo-linking', () => ({ openURL: vi.fn(async () => undefined) }));
vi.mock('@/engine/permissions/devices', () => ({
  listPairedDevices: vi.fn(async () => []),
}));
vi.mock('@/engine/tasks/tasks', () => ({
  listTasks: vi.fn(async () => []),
  getTaskStats: vi.fn(async () => ({
    openCount: 0,
    doneCount: 0,
    dueToday: 0,
    overdue: 0,
    nextReminderAt: null,
  })),
  createTask: vi.fn(),
  updateTask: vi.fn(),
  completeTask: vi.fn(),
  deleteTask: vi.fn(),
}));
vi.mock('@/engine/agent-actions/service', () => ({
  AGENT_ACTION_PROJECT_ID: 'orbit-agent-actions',
}));
vi.mock('@/engine/chat/chat', () => ({
  getChatStore: () => ({ listConversations: vi.fn(async () => []) }),
}));
vi.mock('@/engine/agent-runtime/workflows', () => ({
  WorkflowStore: class {
    list() {
      return Promise.resolve([]);
    }
    listRuns() {
      return Promise.resolve([]);
    }
  },
}));
vi.mock('@/engine/buddy/index', () => ({
  listUserBuddies: vi.fn(async () => []),
  getUserBuddy: vi.fn(async () => null),
  listBuddyActivities: vi.fn(async () => []),
  getInventory: vi.fn(async () => []),
  getEvolutionBranches: vi.fn(() => []),
  canEvolveTo: vi.fn(() => ({ ok: false, missing: [] })),
  getForm: vi.fn(() => undefined),
  setActiveBuddy: vi.fn(async () => undefined),
  tryEvolve: vi.fn(async () => ({ ok: false, error: 'unavailable' })),
}));
vi.mock('@/engine/mcp/registry', () => ({
  getMcpStatuses: vi.fn(() => []),
  getMcpToolCount: vi.fn(() => 0),
  syncMcpTools: vi.fn(async () => ({ statuses: [], toolCount: 0, syncedAt: 0 })),
}));
vi.mock('@/engine/mcp/settings', () => ({
  loadMcpServers: vi.fn(async () => []),
}));

describe('bundled plugin manifests', () => {
  it('validates every shipped manifest with the canonical validator', () => {
    for (const manifest of [
      ...CORE_PLUGIN_MANIFESTS,
      DIAGNOSTICS_MANIFEST,
      ...NATIVE_PLUGIN_MANIFESTS,
    ]) {
      const result = validateManifest(manifest);
      const detail = result.ok ? '' : `: ${result.errors.join('; ')}`;
      expect(result.ok, `${manifest.pluginId}${detail}`).toBe(true);
    }
  });

  it('keeps native plugin ids unique, reserved and official', () => {
    const ids = NATIVE_PLUGIN_MANIFESTS.map((manifest) => manifest.pluginId);
    expect(new Set(ids).size).toBe(ids.length);

    for (const manifest of NATIVE_PLUGIN_MANIFESTS) {
      expect(manifest.pluginId.startsWith('orbit.builtin.')).toBe(true);
      expect(manifest.manifestVersion).toBe(1);
      expect(manifest.entryPoint.kind).toBe('builtin');
      expect(manifest.publisher.verified).toBe(true);
    }
  });
});

describe('ORBIT Agent native plugin', () => {
  it('declares least-privilege permissions and core dependencies', () => {
    const manifest = NATIVE_PLUGIN_MANIFESTS.find(
      (entry) => entry.pluginId === AGENT_PLUGIN_ID
    );

    expect(manifest).toBeDefined();
    expect(manifest?.permissions).toEqual(['ai.invoke']);
    expect(manifest?.capabilities).toEqual(expect.arrayContaining(['ai.context', 'tools.ai']));
    expect(manifest?.dependencies.map((dependency) => dependency.pluginId)).toEqual(
      expect.arrayContaining([
        'orbit.core.session',
        'orbit.core.tools',
        'orbit.core.llm',
      ])
    );
    expect(manifest?.lifecycleHooks).toEqual(
      expect.arrayContaining(['onStart', 'onStop', 'onError'])
    );
  });

  it('registers read-only tools through the canonical registry', async () => {
    const harness = await createNativeHarness();

    await harness.registry.install(AGENT_PLUGIN_ID);
    await harness.permissions.grant(AGENT_PLUGIN_ID, ['ai.invoke'], 'core', 'test');
    const record = await harness.registry.enable(AGENT_PLUGIN_ID);

    expect(record.status).toBe('running');
    expect(harness.toolHost.has('plugin__orbit_builtin_agent__agent_status')).toBe(true);
    expect(harness.toolHost.has('plugin__orbit_builtin_agent__agent_list_tools')).toBe(true);

    const tool = harness.toolHost.tools.get('plugin__orbit_builtin_agent__agent_status');
    expect(tool).toBeDefined();
    const result = await tool!.execute({ db: {} as never, userId: 1 }, {});
    expect(JSON.parse(result.content)).toMatchObject({ ok: true });

    const list = harness.toolHost.tools.get(
      'plugin__orbit_builtin_agent__agent_list_tools'
    )!;
    const before = agentToolRegistry.descriptors().length;
    const added = Array.from({ length: 5 }, (_, index) => `test_listing_tool_${index}`);
    try {
      for (const name of added) {
        agentToolRegistry.register({
          definition: {
            name,
            description: 'test',
            parameters: { type: 'object', properties: {} },
          },
          meta: { source: 'builtin' },
          execute: async () => ({ content: '{}', trace: '' }),
        });
      }

      const listed = JSON.parse(
        (await list.execute({ db: {} as never, userId: 1 }, { limit: 1 })).content
      ) as { total: number; tools: unknown[] };
      expect(listed.total).toBeGreaterThanOrEqual(before + 5);
      expect(listed.tools).toHaveLength(1);
    } finally {
      for (const name of added) {
        agentToolRegistry.unregister(name);
      }
    }

    await harness.registry.disable(AGENT_PLUGIN_ID);
    expect(harness.toolHost.has('plugin__orbit_builtin_agent__agent_status')).toBe(false);
  });

  it('pairs every native manifest with reviewed code', () => {
    expect(NATIVE_PLUGIN_DEFINITIONS.length).toBeGreaterThan(0);

    for (const definition of NATIVE_PLUGIN_DEFINITIONS) {
      expect(definition.manifest.entryPoint.kind).toBe('builtin');
      expect(typeof definition.implementation.activate).toBe('function');
    }
  });

  it('activates every native plugin with awaited, permission-valid tool registration', async () => {
    const harness = await createNativeHarness();

    for (const definition of NATIVE_PLUGIN_DEFINITIONS) {
      const { manifest } = definition;
      await harness.registry.install(manifest.pluginId);
      await harness.permissions.grant(
        manifest.pluginId,
        manifest.permissions,
        'core',
        'test'
      );
      const record = await harness.registry.enable(manifest.pluginId);

      expect(record.status, manifest.pluginId).toBe('running');
      expect(record.error, manifest.pluginId).toBeNull();

      const prefix = `plugin__${manifest.pluginId
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')}__`;
      expect(
        Array.from(harness.toolHost.tools.keys()).some((name) =>
          name.startsWith(prefix)
        ),
        `${manifest.pluginId} should register at least one tool`
      ).toBe(true);

      await harness.registry.disable(manifest.pluginId);
    }
  });
});

describe('ORBIT Web Research native plugin', () => {
  it('declares ai.invoke so its tools can register', async () => {
    const manifest = NATIVE_PLUGIN_MANIFESTS.find(
      (entry) => entry.pluginId === WEB_RESEARCH_PLUGIN_ID
    );

    expect(manifest?.permissions).toEqual(
      expect.arrayContaining(['ai.invoke', 'network.access', 'storage.read', 'storage.write'])
    );

    const harness = await createNativeHarness();
    await harness.registry.install(WEB_RESEARCH_PLUGIN_ID);
    await harness.permissions.grant(
      WEB_RESEARCH_PLUGIN_ID,
      manifest!.permissions,
      'core',
      'test'
    );
    const record = await harness.registry.enable(WEB_RESEARCH_PLUGIN_ID);

    expect(record.status).toBe('running');
    for (const tool of ['web_fetch', 'news_digest', 'page_monitor']) {
      expect(
        harness.toolHost.has(`plugin__orbit_builtin_web_research__${tool}`),
        tool
      ).toBe(true);
    }
  });

  it('isolates page-monitor baselines between users', async () => {
    const harness = await createNativeHarness();
    const manifest = NATIVE_PLUGIN_MANIFESTS.find(
      (entry) => entry.pluginId === WEB_RESEARCH_PLUGIN_ID
    )!;
    await harness.registry.install(WEB_RESEARCH_PLUGIN_ID);
    await harness.permissions.grant(
      WEB_RESEARCH_PLUGIN_ID,
      manifest.permissions,
      'core',
      'test'
    );
    await harness.registry.enable(WEB_RESEARCH_PLUGIN_ID);

    const monitor = harness.toolHost.tools.get(
      'plugin__orbit_builtin_web_research__page_monitor'
    )!;
    const db = createTestDatabase();

    try {
      await db.execAsync(`
        CREATE TABLE plugin_kv (
          plugin_id TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          bytes INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (plugin_id, key)
        )
      `);
      const run = async (userId: number, body: string) => {
        sandboxMocks.body = body;
        const result = await monitor.execute(
          { db, userId },
          { url: 'https://example.com/page' }
        );
        return JSON.parse(result.content) as Record<string, unknown>;
      };

      const first = await run(7, 'alpha');
      expect(first).toMatchObject({ ok: true, baselineCreated: true, previousHash: null });

      const otherUser = await run(8, 'beta');
      expect(otherUser).toMatchObject({
        ok: true,
        baselineCreated: true,
        previousHash: null,
      });

      const ownerAgain = await run(7, 'beta');
      expect(ownerAgain).toMatchObject({
        ok: true,
        baselineCreated: false,
        changed: true,
        previousHash: first.hash,
      });
    } finally {
      db.close();
    }
  });

  it('reconciles a persisted pre-fix manifest and recovers the failed install', async () => {
    const harness = createHarness();
    registerNativePluginImplementations(harness.registry);
    const coreTools = CORE_PLUGIN_MANIFESTS.find(
      (manifest) => manifest.pluginId === 'orbit.core.tools'
    )!;
    await harness.registry.adopt(coreTools, {
      trustLevel: 'official',
      source: 'builtin',
      status: 'running',
      enabled: true,
    });

    const current = NATIVE_PLUGIN_MANIFESTS.find(
      (manifest) => manifest.pluginId === WEB_RESEARCH_PLUGIN_ID
    )!;
    const oldManifest = {
      ...current,
      permissions: current.permissions.filter(
        (permission) => permission !== 'ai.invoke'
      ),
    };

    harness.registry.discover(oldManifest, {
      trustLevel: 'official',
      source: 'builtin',
    });
    await harness.registry.install(WEB_RESEARCH_PLUGIN_ID);
    await harness.permissions.grant(
      WEB_RESEARCH_PLUGIN_ID,
      oldManifest.permissions,
      'core',
      'test'
    );
    await expect(harness.registry.enable(WEB_RESEARCH_PLUGIN_ID)).rejects.toThrow(
      /ai\.invoke/
    );
    expect(harness.registry.getRecord(WEB_RESEARCH_PLUGIN_ID)?.status).toBe('error');

    await expect(
      harness.registry.reconcileBundledManifest(current, {
        approveAddedPermissions: [],
      })
    ).rejects.toThrow(/ai\.invoke/);

    const reconciled = await harness.registry.reconcileBundledManifest(current, {
      approveAddedPermissions: current.permissions,
      grantSource: 'core',
      grantDetail: 'test reconcile',
    });
    expect(reconciled.changed).toBe(true);
    expect(reconciled.record.manifest.permissions).toContain('ai.invoke');
    expect(harness.permissions.has(WEB_RESEARCH_PLUGIN_ID, 'ai.invoke')).toBe(true);
    expect(reconciled.record.status).toBe('error');

    const enabled = await harness.registry.enable(WEB_RESEARCH_PLUGIN_ID);
    expect(enabled.status).toBe('running');
    expect(
      harness.toolHost.has('plugin__orbit_builtin_web_research__web_fetch')
    ).toBe(true);
  });
});

function fakeAgentConfigDb(): SQLiteDatabase {
  let row: Record<string, unknown> | null = null;

  return {
    getFirstAsync: vi.fn(async () => row),
    runAsync: vi.fn(
      async (
        _sql: string,
        userId: number,
        agentId: string,
        instructions: string,
        memory: string,
        toolAccessMode: string,
        allowedTools: string,
        createdAt: number,
        updatedAt: number
      ) => {
        row = {
          user_id: userId,
          agent_id: agentId,
          instructions,
          memory,
          tool_access_mode: toolAccessMode,
          allowed_tools: allowedTools,
          created_at: createdAt,
          updated_at: updatedAt,
        };
      }
    ),
  } as unknown as SQLiteDatabase;
}

describe('ORBIT Memory native plugin', () => {
  it('reads and writes scoped memory with explicit write approval', async () => {
    const confirmSensitiveTool = vi.fn(async () => true);
    const harness = await createNativeHarness({ confirmSensitiveTool });

    await harness.registry.install(MEMORY_PLUGIN_ID);
    await harness.permissions.grant(
      MEMORY_PLUGIN_ID,
      ['ai.invoke', 'storage.read', 'storage.write'],
      'core',
      'test'
    );
    const record = await harness.registry.enable(MEMORY_PLUGIN_ID);
    expect(record.status).toBe('running');

    const db = fakeAgentConfigDb();
    const context = { db, userId: 7 };
    const read = harness.toolHost.tools.get(
      'plugin__orbit_builtin_memory__memory_read'
    );
    const write = harness.toolHost.tools.get(
      'plugin__orbit_builtin_memory__memory_write'
    );
    expect(read).toBeDefined();
    expect(write).toBeDefined();

    const before = await read!.execute(context, {});
    expect(JSON.parse(before.content)).toMatchObject({
      ok: true,
      agentId: 'master',
      memory: '',
    });

    const blankAgent = await read!.execute(context, { agentId: '   ' });
    expect(JSON.parse(blankAgent.content)).toMatchObject({
      ok: true,
      agentId: 'master',
      memory: '',
    });

    const saved = await write!.execute(context, {
      memory: 'Prefer concise answers.',
    });
    expect(JSON.parse(saved.content)).toMatchObject({
      ok: true,
      memory: 'Prefer concise answers.',
    });
    expect(confirmSensitiveTool).toHaveBeenCalledWith(
      expect.objectContaining({ toolName: 'memory_write' })
    );

    const after = await read!.execute(context, {});
    expect(JSON.parse(after.content)).toMatchObject({
      ok: true,
      memory: 'Prefer concise answers.',
    });
  });

  it('refuses to persist secret-looking memory values', async () => {
    const harness = await createNativeHarness({
      confirmSensitiveTool: vi.fn(async () => true),
    });
    await harness.registry.install(MEMORY_PLUGIN_ID);
    await harness.permissions.grant(
      MEMORY_PLUGIN_ID,
      ['ai.invoke', 'storage.read', 'storage.write'],
      'core',
      'test'
    );
    await harness.registry.enable(MEMORY_PLUGIN_ID);

    const write = harness.toolHost.tools.get(
      'plugin__orbit_builtin_memory__memory_write'
    );
    const result = await write!.execute(
      { db: fakeAgentConfigDb(), userId: 7 },
      { memory: 'api_key=super-secret-value' }
    );
    expect(JSON.parse(result.content)).toMatchObject({ ok: false });
  });
});
