import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  disposePluginPlatform,
  initializePluginPlatform,
  PluginPlatformRuntime,
} from '@/engine/plugins/platform';

import type { PluginPersistence } from '@/engine/plugins/persistence';
import { SqlitePluginPersistence } from '@/engine/plugins/persistence';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

const mocks = vi.hoisted(() => ({
  loadMcpServers: vi.fn(async () => []),
  refreshMcpTools: vi.fn(async () => ({
    statuses: [],
    toolCount: 0,
    syncedAt: 0,
  })),
  setMcpToolGate: vi.fn(),
}));

vi.mock('@/engine/mcp/settings', () => ({
  loadMcpServers: mocks.loadMcpServers,
}));
vi.mock('@/engine/mcp/registry', () => ({
  refreshMcpTools: mocks.refreshMcpTools,
  setMcpToolGate: mocks.setMcpToolGate,
}));
vi.mock('@/engine/monitoring/settings', () => ({
  loadMonitorSettings: vi.fn(async () => undefined),
}));
vi.mock('@/engine/sandbox/manager', () => ({
  getMobileSandboxManager: () => ({
    onAudit: () => () => undefined,
  }),
}));
vi.mock('@/engine/sandbox/mcp-fetch', () => ({
  installSandboxMcpFetch: vi.fn(),
}));
vi.mock('@/engine/plugins/channel-post-notifications', () => ({
  presentPluginPostNotification: vi.fn(async () => true),
}));
vi.mock('@/engine/plugins/channel-post-service', () => ({
  createPluginChannelPostHandler: () => async () => true,
}));
vi.mock('@/platform/auth/auth', () => ({
  getUserForSession: vi.fn(async () => null),
}));
vi.mock('@/platform/storage/session-storage', () => ({
  getStoredSessionToken: vi.fn(async () => null),
}));

vi.mock('@/engine/plugins/native/index', () => {
  const manifest = {
    manifestVersion: 1,
    pluginId: 'orbit.builtin.test-native',
    name: 'Test Native Plugin',
    version: '1.0.0',
    description: 'A tiny native plugin used by platform bootstrap tests.',
    author: { name: 'ORBIT' },
    publisher: { id: 'orbit', name: 'ORBIT', verified: true },
    category: 'service',
    icon: 'extension-puzzle-outline',
    minimumOrbitVersion: '1.0.0',
    platformSupport: ['android', 'ios', 'web'],
    entryPoint: { kind: 'builtin', moduleId: 'test-native' },
    permissions: [],
    capabilities: [],
    dependencies: [],
    optionalDependencies: [],
    routes: [],
    navigationEntries: [],
    dashboardWidgets: [],
    settingsSections: [],
    settingsSchema: [],
    toolbarActions: [],
    contextActions: [],
    mcpTools: [],
    events: { emits: [], listens: [] },
    lifecycleHooks: [],
    dataSchemaVersion: 1,
    updatePolicy: 'manual',
  };

  return {
    NATIVE_PLUGIN_MANIFESTS: [manifest],
    NATIVE_PLUGIN_READMES: {},
    registerNativePluginImplementations: (registry: {
      registerImplementation: (pluginId: string, implementation: unknown) => void;
    }) => {
      registry.registerImplementation(manifest.pluginId, {
        activate: async () => undefined,
      });
    },
  };
});

type WriteCounts = {
  upsertPlugin: number;
  appendInstallHistory: number;
  setMeta: number;
  upsertPermission: number;
  appendPermissionAudit: number;
  saveVersion: number;
  transaction: number;
};

function emptyCounts(): WriteCounts {
  return {
    upsertPlugin: 0,
    appendInstallHistory: 0,
    setMeta: 0,
    upsertPermission: 0,
    appendPermissionAudit: 0,
    saveVersion: 0,
    transaction: 0,
  };
}

function countingPersistence(
  db: TestDatabase,
  counts: WriteCounts
): PluginPersistence {
  const base = new SqlitePluginPersistence(db);

  return new Proxy(base, {
    get(target, property) {
      const value = Reflect.get(target, property, target);

      if (typeof value !== 'function') {
        return value;
      }

      if (typeof property === 'string' && property in counts) {
        return (...args: unknown[]) => {
          counts[property as keyof WriteCounts] += 1;
          return value.apply(target, args);
        };
      }

      return value.bind(target);
    },
  }) as PluginPersistence;
}

const databases: TestDatabase[] = [];

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  for (const db of databases.splice(0)) {
    db.close();
  }
});

async function platformDatabase(): Promise<TestDatabase> {
  const db = openTestDatabase();
  databases.push(db);
  await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  return db;
}

function createRuntime(
  db: TestDatabase,
  persistence: PluginPersistence,
  logger = vi.fn()
): PluginPlatformRuntime {
  return new PluginPlatformRuntime({
    db,
    platform: 'android',
    appVersion: '1.10.7',
    persistence,
    logger,
  });
}

describe('PluginPlatformRuntime bootstrap', () => {
  it('installs the MCP tool gate in the constructor before bootstrap', async () => {
    const db = await platformDatabase();
    const runtime = createRuntime(db, new SqlitePluginPersistence(db));

    expect(mocks.setMcpToolGate).toHaveBeenCalledTimes(1);
    expect(mocks.loadMcpServers).not.toHaveBeenCalled();

    runtime.dispose();
  });

  it('reinstalls the MCP gate when returning an existing singleton', async () => {
    const db = await platformDatabase();
    disposePluginPlatform();
    mocks.setMcpToolGate.mockClear();

    const first = initializePluginPlatform({
      db,
      platform: 'android',
      persistence: new SqlitePluginPersistence(db),
    });
    expect(mocks.setMcpToolGate).toHaveBeenCalledTimes(1);

    const second = initializePluginPlatform({
      db,
      platform: 'android',
      persistence: new SqlitePluginPersistence(db),
    });

    expect(second).toBe(first);
    expect(mocks.setMcpToolGate).toHaveBeenCalledTimes(2);

    disposePluginPlatform();
    expect(mocks.setMcpToolGate).toHaveBeenLastCalledWith(null);
  });

  it('boots once, batches core adoption, and avoids duplicate startup work', async () => {
    const db = await platformDatabase();
    const firstCounts = emptyCounts();
    const first = createRuntime(db, countingPersistence(db, firstCounts));
    const listener = vi.fn();
    first.subscribe(listener);

    await Promise.all([first.initialize(), first.initialize()]);

    expect(listener).toHaveBeenCalledTimes(1);

    expect(first.isReady()).toBe(true);
    expect(first.getError()).toBeNull();
    expect(mocks.setMcpToolGate).toHaveBeenCalledTimes(1);
    expect(firstCounts.upsertPlugin).toBeGreaterThan(0);
    expect(firstCounts.transaction).toBeGreaterThanOrEqual(3);

    const snapshot = first.getSnapshot();
    expect(snapshot.ready).toBe(true);
    expect(snapshot.corePluginIds).toContain('orbit.core.session');
    expect(
      snapshot.summaries.find(
        (summary) => summary.manifest.pluginId === 'orbit.builtin.test-native'
      )?.status
    ).toBe('running');
    first.dispose();

    const secondCounts = emptyCounts();
    const second = createRuntime(db, countingPersistence(db, secondCounts));

    await second.initialize();

    expect(second.isReady()).toBe(true);
    expect(second.registry.getRecord('orbit.builtin.test-native')).toMatchObject({
      status: 'running',
      enabled: true,
    });
    expect(secondCounts.setMeta).toBe(0);
    expect(secondCounts.transaction).toBeGreaterThanOrEqual(2);
    expect(secondCounts.upsertPlugin).toBeLessThan(firstCounts.upsertPlugin);

    const history = await second.registry.installHistory(
      'orbit.builtin.test-native',
      20
    );
    expect(history.filter((entry) => entry.action === 'install')).toHaveLength(2);
    expect(history.filter((entry) => entry.action === 'enable')).toHaveLength(2);
    second.dispose();
  });

  it('loads persisted plugins and permission grants from the database', async () => {
    const db = await platformDatabase();
    const first = createRuntime(db, new SqlitePluginPersistence(db));
    await first.initialize();
    first.dispose();

    const second = createRuntime(db, new SqlitePluginPersistence(db));
    await second.initialize();

    expect(second.registry.getRecord('orbit.core.session')?.status).toBe('running');
    expect(second.registry.getRecord('orbit.builtin.diagnostics')?.status).toBe(
      'running'
    );
    expect(second.permissions.activeGrants('orbit.builtin.diagnostics')).toEqual([
      'ai.invoke',
      'ui.contribute',
    ]);
    second.dispose();
  });
});
