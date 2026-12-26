import type { SQLiteDatabase } from 'expo-sqlite';
import { describe, expect, it, vi } from 'vitest';

import { NATIVE_PLUGIN_MANIFESTS, SANDBOX_PLUGIN_ID } from '@/engine/plugins/native/index';
import { createNativeHarness } from '@/engine/plugins/__tests__/native-harness';
import { createTestDatabase } from '@/testing/node-sqlite';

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

vi.mock('@/engine/plugins/storage', () => {
  const store = new Map<string, unknown>();
  return {
    PluginKeyValueStorage: class {
      async get(_pluginId: string, key: string) {
        return store.get(key) ?? null;
      }
      async set(_pluginId: string, key: string, value: unknown) {
        store.set(key, value);
      }
      async delete(_pluginId: string, key: string) {
        store.delete(key);
      }
    },
  };
});

const mocks = vi.hoisted(() => ({
  initialize: vi.fn(),
  getSnapshot: vi.fn(),
  validateManifest: vi.fn(),
  checkPermission: vi.fn(),
  validatePath: vi.fn(),
  validateNetwork: vi.fn(),
  validateRequest: vi.fn(),
  authorizeOperation: vi.fn(),
  requestOperationApproval: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  listFiles: vi.fn(),
  statFile: vi.fn(),
  searchFiles: vi.fn(),
  fetchUrl: vi.fn(),
}));

vi.mock('@/engine/sandbox/manager', () => ({
  getMobileSandboxManager: () => ({
    initialize: mocks.initialize,
    getSnapshot: mocks.getSnapshot,
    validateManifest: mocks.validateManifest,
    checkPermission: mocks.checkPermission,
    validatePath: mocks.validatePath,
    validateNetwork: mocks.validateNetwork,
    validateRequest: mocks.validateRequest,
    authorizeOperation: mocks.authorizeOperation,
    requestOperationApproval: mocks.requestOperationApproval,
    readFile: mocks.readFile,
    writeFile: mocks.writeFile,
    listFiles: mocks.listFiles,
    statFile: mocks.statFile,
    searchFiles: mocks.searchFiles,
    fetchUrl: mocks.fetchUrl,
    onAudit: () => () => undefined,
  }),
}));

async function enableSandbox() {
  const confirmSensitiveTool = vi.fn(async () => true);
  const harness = await createNativeHarness({ confirmSensitiveTool });
  const manifest = NATIVE_PLUGIN_MANIFESTS.find(
    (entry) => entry.pluginId === SANDBOX_PLUGIN_ID
  )!;

  await harness.registry.install(SANDBOX_PLUGIN_ID);
  await harness.permissions.grant(
    SANDBOX_PLUGIN_ID,
    manifest.permissions,
    'core',
    'test'
  );
  await harness.registry.enable(SANDBOX_PLUGIN_ID);
  return { harness, confirmSensitiveTool };
}

const context = { db: {} as SQLiteDatabase, userId: 7 };

const audit = {
  id: 'audit-1',
  at: 1,
  pluginId: 'local.test.plugin',
  operation: 'manifest.validate',
  decision: 'allow',
  reasonCode: 'valid',
  permission: null,
  resourceHash: null,
  bytes: 0,
  durationMs: 0,
  policyVersion: 2,
};

/** SHA-256 of "hello", lowercase hex, as the host computes it. */
const CONTENT_HASH =
  '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';

describe('ORBIT Sandbox native plugin', () => {
  it('is Android-only and declares its sandbox permissions', () => {
    const manifest = NATIVE_PLUGIN_MANIFESTS.find(
      (entry) => entry.pluginId === SANDBOX_PLUGIN_ID
    )!;

    expect(manifest.platformSupport).toEqual(['android']);
    expect(manifest.permissions).toEqual([
      'ai.invoke',
      'files.read',
      'files.write',
      'network.access',
      'sandbox.inspect',
      'storage.read',
      'storage.write',
    ]);
    expect(manifest.version).toBe('2.1.0');
  });

  it('exposes the security policy without executing anything', async () => {
    const { harness } = await enableSandbox();
    mocks.initialize.mockResolvedValue({
      coreVersion: '0.2.0',
      policyVersion: 3,
      isolation: 'android-isolated-process',
      securityCapabilities: ['manifest-validation', 'permission-enforcement'],
      allowedOperations: ['file.read', 'file.stat', 'network.request'],
      permissions: ['files.read', 'sandbox.inspect'],
      execution: false,
      limits: { maxFileBytes: 262144, approvalTtlSeconds: 300 },
    });
    mocks.getSnapshot.mockReturnValue({ sessions: [], busy: 0 });

    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_policy'
    );
    const result = JSON.parse((await tool!.execute(context, {})).content);

    expect(result).toMatchObject({
      ok: true,
      policyVersion: 3,
      execution: false,
      isolation: 'android-isolated-process',
      sessionCount: 0,
      busy: 0,
    });
  });

  it('rejects a stale policy version', async () => {
    const { harness } = await enableSandbox();
    mocks.initialize.mockResolvedValue({
      coreVersion: '0.2.0',
      policyVersion: 2,
      isolation: 'android-isolated-process',
      securityCapabilities: ['manifest-validation'],
      allowedOperations: ['file.read'],
      permissions: ['files.read'],
      execution: false,
      limits: {},
    });
    mocks.getSnapshot.mockReturnValue({ sessions: [], busy: 0 });

    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_policy'
    );
    const result = JSON.parse((await tool!.execute(context, {})).content);

    expect(result).toMatchObject({ ok: false });
  });

  it('rejects a policy that still advertises execution', async () => {
    const { harness } = await enableSandbox();
    mocks.initialize.mockResolvedValue({
      coreVersion: '0.2.0',
      policyVersion: 3,
      isolation: 'android-isolated-process',
      securityCapabilities: [],
      allowedOperations: [],
      permissions: [],
      execution: true,
      limits: {},
    });

    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_policy'
    );
    const result = JSON.parse((await tool!.execute(context, {})).content);
    expect(result).toMatchObject({ ok: false });
  });

  it('validates manifests and rejects execution-shaped declarations', async () => {
    const { harness, confirmSensitiveTool } = await enableSandbox();
    mocks.validateManifest.mockResolvedValue({
      ok: false,
      errors: ['Manifest field "program" is not allowed.'],
      policyVersion: 2,
      audit: { ...audit, decision: 'deny', reasonCode: 'invalid_manifest' },
    });

    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_validate_manifest'
    );
    const result = JSON.parse(
      (await tool!.execute(context, { manifest: { pluginId: 'x.y' } })).content
    );

    expect(result).toMatchObject({
      ok: true,
      validation: { ok: false },
    });
    expect(JSON.stringify(result)).toMatch(/program/);
    expect(confirmSensitiveTool).not.toHaveBeenCalled();
  });

  it('validates paths and networks without touching either resource', async () => {
    const { harness } = await enableSandbox();
    mocks.validatePath.mockResolvedValue({
      ok: false,
      normalizedPath: null,
      errors: ['path_traversal: Path traversal segments are not allowed.'],
      policyVersion: 2,
      audit: { ...audit, decision: 'deny', operation: 'path.validate' },
    });
    mocks.validateNetwork.mockResolvedValue({
      ok: true,
      normalizedUrl: 'https://example.com/path',
      errors: [],
      policyVersion: 2,
      audit,
    });

    const pathTool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_validate_path'
    );
    const networkTool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_validate_network'
    );

    const pathResult = JSON.parse(
      (await pathTool!.execute(context, { path: '../secret' })).content
    );
    const networkResult = JSON.parse(
      (await networkTool!.execute(context, { url: 'https://example.com/path' })).content
    );

    expect(pathResult.report.ok).toBe(false);
    expect(pathResult.report.normalizedPath).toBeNull();
    expect(networkResult.report.normalizedUrl).toBe('https://example.com/path');
    expect(mocks.validatePath).toHaveBeenCalledWith('../secret');
  });

  it('authorizes operations without performing them and fails closed on bridge errors', async () => {
    const { harness } = await enableSandbox();
    mocks.authorizeOperation.mockResolvedValueOnce({
      decision: 'deny',
      operation: 'file.read',
      permission: 'files.read',
      normalizedResource: null,
      reason: 'A fresh user approval is required for files.read.',
      reasonCode: 'approval_required',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, decision: 'deny', reasonCode: 'approval_required' },
    });

    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_authorize_operation'
    );

    const denied = JSON.parse(
      (
        await tool!.execute(context, {
          manifest: { pluginId: 'local.test.plugin', version: '1.0.0' },
          operation: 'file.read',
          resource: { path: 'orbit/note.txt' },
        })
      ).content
    );
    expect(denied.decision.decision).toBe('deny');
    expect(denied.decision.reasonCode).toBe('approval_required');

    mocks.authorizeOperation.mockRejectedValueOnce(
      new Error('The ORBIT mobile sandbox is only available on Android.')
    );
    const unavailable = JSON.parse(
      (
        await tool!.execute(context, {
          manifest: { pluginId: 'local.test.plugin', version: '1.0.0' },
          operation: 'file.read',
          resource: { path: 'orbit/note.txt' },
        })
      ).content
    );
    expect(unavailable).toMatchObject({ ok: false });
  });

  it('reads a normalized app-private path only after approval', async () => {
    const { harness } = await enableSandbox();
    mocks.requestOperationApproval.mockClear();
    mocks.readFile.mockClear();
    mocks.initialize.mockResolvedValue({});
    mocks.validatePath.mockResolvedValue({
      ok: true,
      normalizedPath: 'orbit/note.txt',
      errors: [],
      policyVersion: 2,
      audit,
    });
    const approval = {
      permission: 'files.read',
      resource: 'orbit/note.txt',
      grantedAt: 1,
      expiresAt: 2,
      requestId: 'sandbox-approval-1',
    };
    mocks.requestOperationApproval.mockResolvedValue(approval);
    mocks.readFile.mockResolvedValue({
      decision: 'allow',
      operation: 'file.read',
      permission: 'files.read',
      normalizedResource: 'orbit/note.txt',
      path: 'orbit/note.txt',
      content: 'hello',
      bytesRead: 5,
      reason: 'Permission, approval and path policy allowed the read.',
      reasonCode: 'allowed',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, operation: 'file.read' },
    });

    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_read_file'
    );
    const result = JSON.parse(
      (
        await tool!.execute(context, {
          path: './orbit//note.txt',
        })
      ).content
    );

    expect(result).toMatchObject({
      ok: true,
      read: { decision: 'allow', content: 'hello', bytesRead: 5 },
    });
    expect(mocks.validatePath).toHaveBeenCalledWith('./orbit//note.txt');
    expect(mocks.requestOperationApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        pluginId: SANDBOX_PLUGIN_ID,
        permission: 'files.read',
        resource: 'orbit/note.txt',
      })
    );
    expect(mocks.readFile).toHaveBeenCalledWith(
      expect.objectContaining({
        pluginId: SANDBOX_PLUGIN_ID,
        path: 'orbit/note.txt',
        approval,
        grantedPermissions: expect.arrayContaining(['files.read']),
      })
    );
  });

  it('rejects an unsafe path before asking for approval', async () => {
    const { harness } = await enableSandbox();
    mocks.requestOperationApproval.mockClear();
    mocks.readFile.mockClear();
    mocks.validatePath.mockResolvedValue({
      ok: false,
      normalizedPath: null,
      errors: ['path_traversal: Path traversal segments are not allowed.'],
      policyVersion: 2,
      audit: { ...audit, decision: 'deny', operation: 'path.validate' },
    });

    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_read_file'
    );
    const result = JSON.parse(
      (await tool!.execute(context, { path: '../secret' })).content
    );

    expect(result).toMatchObject({ ok: false });
    expect(result.error).toContain('path_traversal');
    expect(mocks.requestOperationApproval).not.toHaveBeenCalled();
    expect(mocks.readFile).not.toHaveBeenCalled();
  });

  it('writes content bound to the exact path and SHA-256 approval', async () => {
    const { harness } = await enableSandbox();
    const db = createTestDatabase();
    mocks.requestOperationApproval.mockClear();
    mocks.writeFile.mockClear();
    mocks.initialize.mockResolvedValue({ limits: { maxFileBytes: 262_144 } });
    mocks.validatePath.mockResolvedValue({
      ok: true,
      normalizedPath: 'orbit/notes/today.txt',
      errors: [],
      policyVersion: 2,
      audit,
    });
    const approval = {
      permission: 'files.write',
      resource: `orbit/notes/today.txt#${CONTENT_HASH}`,
      grantedAt: 1,
      expiresAt: 2,
      requestId: 'sandbox-approval-write',
    };
    mocks.requestOperationApproval.mockResolvedValue(approval);
    mocks.writeFile.mockResolvedValue({
      decision: 'allow',
      operation: 'file.write',
      permission: 'files.write',
      normalizedResource: 'orbit/notes/today.txt',
      path: 'orbit/notes/today.txt',
      bytesWritten: 5,
      reason: 'Permission, approval and path policy allowed the write.',
      reasonCode: 'allowed',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, operation: 'file.write' },
    });

    try {
      const tool = harness.toolHost.tools.get(
        'plugin__orbit_builtin_sandbox__sandbox_write_file'
      );
      const result = JSON.parse(
        (
          await tool!.execute(
            { db, userId: 7 },
            { path: './orbit//notes/today.txt', content: 'hello' }
          )
        ).content
      );

      expect(result).toMatchObject({
        ok: true,
        write: { decision: 'allow', bytesWritten: 5 },
      });
      expect(mocks.requestOperationApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          pluginId: SANDBOX_PLUGIN_ID,
          permission: 'files.write',
          resource: `orbit/notes/today.txt#${CONTENT_HASH}`,
        })
      );
      expect(mocks.writeFile).toHaveBeenCalledWith(
        expect.objectContaining({
          path: 'orbit/notes/today.txt',
          content: 'hello',
          contentHash: CONTENT_HASH,
          approval,
          grantedPermissions: expect.arrayContaining(['files.write']),
        })
      );
    } finally {
      db.close();
    }
  });

  it('lists, stats and searches only after separate path-bound approvals', async () => {
    const { harness } = await enableSandbox();
    const db = createTestDatabase();
    mocks.requestOperationApproval.mockClear();
    mocks.listFiles.mockClear();
    mocks.statFile.mockClear();
    mocks.searchFiles.mockClear();
    mocks.initialize.mockResolvedValue({
      limits: {
        maxFileListDepth: 8,
        maxFileSearchResults: 100,
        maxFileSearchQueryChars: 200,
      },
    });
    mocks.validatePath.mockResolvedValue({
      ok: true,
      normalizedPath: 'orbit/notes',
      errors: [],
      policyVersion: 2,
      audit,
    });
    mocks.requestOperationApproval.mockResolvedValue({
      permission: 'files.read',
      resource: 'orbit/notes',
      grantedAt: 1,
      expiresAt: 2,
      requestId: 'sandbox-approval-read',
    });
    mocks.listFiles.mockResolvedValue({
      decision: 'allow',
      operation: 'file.list',
      permission: 'files.read',
      normalizedResource: 'orbit/notes',
      path: 'orbit/notes',
      entries: ['orbit/notes/today.txt'],
      count: 1,
      truncated: false,
      maxDepth: 2,
      reason: 'Permission, approval and path policy allowed the listing.',
      reasonCode: 'allowed',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, operation: 'file.list' },
    });
    mocks.statFile.mockResolvedValue({
      decision: 'allow',
      operation: 'file.stat',
      permission: 'files.read',
      normalizedResource: 'orbit/notes',
      path: 'orbit/notes',
      type: 'directory',
      size: 0,
      modifiedAt: 1,
      reason: 'Permission, approval and path policy allowed the stat.',
      reasonCode: 'allowed',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, operation: 'file.stat' },
    });
    mocks.searchFiles.mockResolvedValue({
      decision: 'allow',
      operation: 'file.search',
      permission: 'files.read',
      normalizedResource: 'orbit/notes',
      path: 'orbit/notes',
      matches: [{ path: 'orbit/notes/today.txt', line: 1, text: 'todo' }],
      count: 1,
      truncated: false,
      reason: 'Permission, approval and path policy allowed the search.',
      reasonCode: 'allowed',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, operation: 'file.search' },
    });

    try {
      const host = harness.toolHost.tools;
      const list = host.get('plugin__orbit_builtin_sandbox__sandbox_list_files');
      const stat = host.get('plugin__orbit_builtin_sandbox__sandbox_stat_file');
      const search = host.get('plugin__orbit_builtin_sandbox__sandbox_search_files');

      const listed = JSON.parse(
        (
          await list!.execute({ db, userId: 7 }, { path: './orbit//notes', maxDepth: 2 })
        ).content
      );
      const statted = JSON.parse(
        (await stat!.execute({ db, userId: 7 }, { path: './orbit//notes' })).content
      );
      const searched = JSON.parse(
        (
          await search!.execute(
            { db, userId: 7 },
            { path: './orbit//notes', query: 'todo', maxResults: 5 }
          )
        ).content
      );

      expect(listed).toMatchObject({ ok: true, list: { count: 1 } });
      expect(statted).toMatchObject({ ok: true, stat: { type: 'directory' } });
      expect(searched).toMatchObject({ ok: true, search: { count: 1 } });
      expect(mocks.listFiles).toHaveBeenCalledWith(
        expect.objectContaining({ path: 'orbit/notes', maxDepth: 2 })
      );
      expect(mocks.statFile).toHaveBeenCalledWith(
        expect.objectContaining({ path: 'orbit/notes' })
      );
      expect(mocks.searchFiles).toHaveBeenCalledWith(
        expect.objectContaining({ path: 'orbit/notes', query: 'todo', maxResults: 5 })
      );
      expect(mocks.requestOperationApproval).toHaveBeenCalledTimes(3);
      expect(mocks.requestOperationApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          permission: 'files.read',
          resource: 'orbit/notes',
        })
      );
    } finally {
      db.close();
    }
  });

  it('fetches a normalized URL with an approval bound to that exact URL', async () => {
    const { harness } = await enableSandbox();
    const db = createTestDatabase();
    mocks.requestOperationApproval.mockClear();
    mocks.fetchUrl.mockClear();
    mocks.initialize.mockResolvedValue({});
    mocks.validateNetwork.mockResolvedValue({
      ok: true,
      normalizedUrl: 'https://api.example.com/v1/items',
      errors: [],
      policyVersion: 2,
      audit: { ...audit, operation: 'network.validate' },
    });
    const approval = {
      permission: 'network.access',
      resource: 'https://api.example.com/v1/items',
      grantedAt: 1,
      expiresAt: 2,
      requestId: 'sandbox-approval-fetch',
    };
    mocks.requestOperationApproval.mockResolvedValue(approval);
    mocks.fetchUrl.mockResolvedValue({
      decision: 'allow',
      operation: 'network.request',
      permission: 'network.access',
      normalizedResource: 'https://api.example.com/v1/items',
      url: 'https://api.example.com/v1/items',
      status: 200,
      headers: { 'content-type': 'text/plain' },
      body: 'hello',
      bytesRead: 5,
      redirects: 0,
      reason: 'Permission, approval, URL and address policy allowed the fetch.',
      reasonCode: 'allowed',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, operation: 'network.request', permission: 'network.access' },
    });

    try {
      const tool = harness.toolHost.tools.get(
        'plugin__orbit_builtin_sandbox__sandbox_fetch_url'
      );
      const result = JSON.parse(
        (
          await tool!.execute(
            { db, userId: 7 },
            { url: '  HTTPS://API.Example.COM/v1/items  ' }
          )
        ).content
      );

      expect(result).toMatchObject({
        ok: true,
        fetch: { decision: 'allow', status: 200, body: 'hello', bytesRead: 5 },
      });
      expect(mocks.validateNetwork).toHaveBeenCalledWith(
        'HTTPS://API.Example.COM/v1/items'
      );
      expect(mocks.requestOperationApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          pluginId: SANDBOX_PLUGIN_ID,
          permission: 'network.access',
          resource: 'https://api.example.com/v1/items',
        })
      );
      expect(mocks.fetchUrl).toHaveBeenCalledWith(
        expect.objectContaining({
          pluginId: SANDBOX_PLUGIN_ID,
          url: 'https://api.example.com/v1/items',
          method: 'GET',
          approval,
          grantedPermissions: expect.arrayContaining(['network.access']),
        })
      );
    } finally {
      db.close();
    }
  });

  it('binds a POST approval to the URL and SHA-256 of the body', async () => {
    const { harness } = await enableSandbox();
    const db = createTestDatabase();
    mocks.requestOperationApproval.mockClear();
    mocks.fetchUrl.mockClear();
    mocks.initialize.mockResolvedValue({});
    mocks.validateNetwork.mockResolvedValue({
      ok: true,
      normalizedUrl: 'https://api.example.com/v1/items',
      errors: [],
      policyVersion: 2,
      audit: { ...audit, operation: 'network.validate' },
    });
    const approval = {
      permission: 'network.access',
      resource: `https://api.example.com/v1/items#${CONTENT_HASH}`,
      grantedAt: 1,
      expiresAt: 2,
      requestId: 'sandbox-approval-post',
    };
    mocks.requestOperationApproval.mockResolvedValue(approval);
    mocks.fetchUrl.mockResolvedValue({
      decision: 'allow',
      operation: 'network.request',
      permission: 'network.access',
      normalizedResource: 'https://api.example.com/v1/items',
      url: 'https://api.example.com/v1/items',
      status: 201,
      headers: {},
      body: '{"ok":true}',
      bytesRead: 11,
      redirects: 0,
      reason: 'Permission, approval, URL and address policy allowed the fetch.',
      reasonCode: 'allowed',
      policyVersion: 2,
      limits: {},
      audit: { ...audit, operation: 'network.request', permission: 'network.access' },
    });

    try {
      const tool = harness.toolHost.tools.get(
        'plugin__orbit_builtin_sandbox__sandbox_fetch_url'
      );
      const result = JSON.parse(
        (
          await tool!.execute(
            { db, userId: 7 },
            {
              url: 'https://api.example.com/v1/items',
              method: 'post',
              body: 'hello',
            }
          )
        ).content
      );

      expect(result).toMatchObject({ ok: true, fetch: { status: 201 } });
      expect(mocks.requestOperationApproval).toHaveBeenCalledWith(
        expect.objectContaining({
          permission: 'network.access',
          resource: `https://api.example.com/v1/items#${CONTENT_HASH}`,
        })
      );
      expect(mocks.fetchUrl).toHaveBeenCalledWith(
        expect.objectContaining({
          method: 'POST',
          body: 'hello',
          approval,
        })
      );
    } finally {
      db.close();
    }
  });

  it('rejects credential headers before asking for approval', async () => {
    const { harness } = await enableSandbox();
    const db = createTestDatabase();
    mocks.requestOperationApproval.mockClear();
    mocks.fetchUrl.mockClear();

    try {
      const tool = harness.toolHost.tools.get(
        'plugin__orbit_builtin_sandbox__sandbox_fetch_url'
      );

      for (const args of [
        { url: 'https://api.example.com', headers: { Authorization: 'Bearer secret' } },
        { url: 'https://api.example.com', headers: { Cookie: 'session=1' } },
        { url: 'https://api.example.com', headers: { 'Proxy-Authorization': 'Basic x' } },
      ]) {
        const result = JSON.parse(
          (await tool!.execute({ db, userId: 7 }, args)).content
        );
        expect(result).toMatchObject({ ok: false });
        expect(result.error).toMatch(/cannot be supplied by a plugin/);
      }

      expect(mocks.requestOperationApproval).not.toHaveBeenCalled();
      expect(mocks.fetchUrl).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });

  it('rejects an unsafe URL before asking for approval', async () => {
    const { harness } = await enableSandbox();
    const db = createTestDatabase();
    mocks.requestOperationApproval.mockClear();
    mocks.fetchUrl.mockClear();
    mocks.initialize.mockResolvedValue({});
    mocks.validateNetwork.mockResolvedValue({
      ok: false,
      normalizedUrl: null,
      errors: ['private_host_not_allowed: Private, loopback and link-local hosts are not allowed.'],
      policyVersion: 2,
      audit: { ...audit, decision: 'deny', operation: 'network.validate' },
    });

    try {
      const tool = harness.toolHost.tools.get(
        'plugin__orbit_builtin_sandbox__sandbox_fetch_url'
      );
      const result = JSON.parse(
        (
          await tool!.execute(
            { db, userId: 7 },
            { url: 'https://127.0.0.1/admin' }
          )
        ).content
      );

      expect(result).toMatchObject({ ok: false });
      expect(result.error).toContain('private_host_not_allowed');
      expect(mocks.requestOperationApproval).not.toHaveBeenCalled();
      expect(mocks.fetchUrl).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });

  it('rejects an unsafe write path before asking for approval', async () => {
    const { harness } = await enableSandbox();
    const db = createTestDatabase();
    mocks.requestOperationApproval.mockClear();
    mocks.writeFile.mockClear();
    mocks.initialize.mockResolvedValue({ limits: { maxFileBytes: 262_144 } });
    mocks.validatePath.mockResolvedValue({
      ok: false,
      normalizedPath: null,
      errors: ['path_traversal: Path traversal segments are not allowed.'],
      policyVersion: 2,
      audit: { ...audit, decision: 'deny', operation: 'path.validate' },
    });

    try {
      const tool = harness.toolHost.tools.get(
        'plugin__orbit_builtin_sandbox__sandbox_write_file'
      );
      const result = JSON.parse(
        (
          await tool!.execute(
            { db, userId: 7 },
            { path: '../secret.txt', content: 'hello' }
          )
        ).content
      );

      expect(result).toMatchObject({ ok: false });
      expect(result.error).toContain('path_traversal');
      expect(mocks.requestOperationApproval).not.toHaveBeenCalled();
      expect(mocks.writeFile).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });
});

describe('sandbox file batch tools', () => {
  it('converts a text file with separate read and write approvals', async () => {
    const { harness } = await enableSandbox();
    mocks.initialize.mockResolvedValue({ limits: { maxFileBytes: 100_000 } });
    mocks.validatePath.mockImplementation(async (value: string) => ({
      ok: true,
      normalizedPath: `/sandbox/${value}`,
    }));
    mocks.requestOperationApproval.mockResolvedValue({
      permission: 'files.read',
      resource: 'x',
      grantedAt: 1,
      expiresAt: 2,
    });
    mocks.readFile.mockResolvedValue({
      decision: 'allow',
      path: '/sandbox/in.json',
      content: '{"a":1}',
    });
    mocks.writeFile.mockResolvedValue({
      decision: 'allow',
      path: '/sandbox/out.md',
      bytesWritten: 15,
    });
    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_file_convert'
    );

    const result = await tool!.execute(
      { db: {} as SQLiteDatabase, userId: 7 },
      { sourcePath: 'in.json', targetPath: 'out.md', from: 'json', to: 'markdown' }
    );
    const data = JSON.parse(result.content) as Record<string, unknown>;

    expect(data).toMatchObject({
      source: '/sandbox/in.json',
      target: '/sandbox/out.md',
      from: 'json',
      to: 'markdown',
    });
    expect(mocks.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ content: expect.stringContaining('```json') })
    );
  });

  it('previews a patch without writing', async () => {
    const { harness } = await enableSandbox();
    mocks.validatePath.mockResolvedValue({ ok: true, normalizedPath: '/sandbox/file.txt' });
    mocks.requestOperationApproval.mockResolvedValue({
      permission: 'files.read',
      resource: 'x',
      grantedAt: 1,
      expiresAt: 2,
    });
    mocks.readFile.mockResolvedValue({
      decision: 'allow',
      path: '/sandbox/file.txt',
      content: 'one\ntwo',
    });
    const tool = harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_file_patch'
    );

    const result = await tool!.execute(
      { db: {} as SQLiteDatabase, userId: 7 },
      { action: 'preview', path: 'file.txt', edits: [{ old: 'two', new: 'TWO' }] }
    );
    const data = JSON.parse(result.content) as Record<string, unknown>;

    expect(data).toMatchObject({ action: 'preview', applied: false, restored: false });
    expect(String(data.diff)).toContain('-two');
    expect(String(data.diff)).toContain('+TWO');
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });
});

describe('sandbox patch rollback', () => {
  async function tool() {
    const { harness } = await enableSandbox();
    mocks.initialize.mockResolvedValue({ limits: { maxFileBytes: 100_000 } });
    mocks.validatePath.mockResolvedValue({ ok: true, normalizedPath: '/sandbox/file.txt' });
    mocks.requestOperationApproval.mockResolvedValue({
      permission: 'files.read',
      resource: 'x',
      grantedAt: 1,
      expiresAt: 2,
    });
    mocks.writeFile.mockResolvedValue({
      decision: 'allow',
      path: '/sandbox/file.txt',
      bytesWritten: 7,
    });
    return harness.toolHost.tools.get(
      'plugin__orbit_builtin_sandbox__sandbox_file_patch'
    )!;
  }

  it('restores the original after an approved patch', async () => {
    const patch = await tool();
    mocks.readFile
      .mockResolvedValueOnce({ decision: 'allow', path: '/sandbox/file.txt', content: 'one\ntwo' })
      .mockResolvedValueOnce({ decision: 'allow', path: '/sandbox/file.txt', content: 'one\nTWO' });
    const context = {
      db: {} as SQLiteDatabase,
      userId: 7,
      grantedPermissions: ['files.read', 'files.write', 'storage.read', 'storage.write'],
    };
    const applied = JSON.parse(
      (
        await patch.execute(context, {
          action: 'apply',
          path: 'file.txt',
          edits: [{ old: 'two', new: 'TWO' }],
        })
      ).content
    ) as Record<string, unknown>;

    expect(applied.applied).toBe(true);

    const undone = JSON.parse(
      (
        await patch.execute(context, {
          action: 'undo',
          patchId: applied.patchId,
        })
      ).content
    ) as Record<string, unknown>;

    expect(undone.restored).toBe(true);
    expect(mocks.writeFile).toHaveBeenLastCalledWith(
      expect.objectContaining({ content: 'one\ntwo' })
    );
  });

  it('refuses to roll back a changed file', async () => {
    const patch = await tool();
    mocks.readFile
      .mockResolvedValueOnce({ decision: 'allow', path: '/sandbox/file.txt', content: 'one\ntwo' })
      .mockResolvedValueOnce({ decision: 'allow', path: '/sandbox/file.txt', content: 'one\nCHANGED' });
    const context = {
      db: {} as SQLiteDatabase,
      userId: 7,
      grantedPermissions: ['files.read', 'files.write', 'storage.read', 'storage.write'],
    };
    const applied = JSON.parse(
      (
        await patch.execute(context, {
          action: 'apply',
          path: 'file.txt',
          edits: [{ old: 'two', new: 'TWO' }],
        })
      ).content
    ) as Record<string, unknown>;

    const failed = JSON.parse(
      (await patch.execute(context, { action: 'undo', patchId: applied.patchId })).content
    ) as Record<string, unknown>;

    expect(failed).toMatchObject({
      ok: false,
      error: expect.stringMatching(/changed after the patch/),
    });
  });

  it('does not let another user undo a saved patch', async () => {
    const patch = await tool();
    mocks.readFile.mockResolvedValueOnce({
      decision: 'allow',
      path: '/sandbox/file.txt',
      content: 'one\ntwo',
    });
    const owner = {
      db: {} as SQLiteDatabase,
      userId: 7,
      grantedPermissions: ['files.read', 'files.write', 'storage.read', 'storage.write'],
    };
    const applied = JSON.parse(
      (
        await patch.execute(owner, {
          action: 'apply',
          path: 'file.txt',
          edits: [{ old: 'two', new: 'TWO' }],
        })
      ).content
    ) as Record<string, unknown>;

    expect(applied.applied).toBe(true);
    mocks.writeFile.mockClear();

    const other = { ...owner, userId: 8 };
    const failed = JSON.parse(
      (await patch.execute(other, { action: 'undo', patchId: applied.patchId })).content
    ) as Record<string, unknown>;

    expect(failed).toMatchObject({
      ok: false,
      error: expect.stringMatching(/no longer available/),
    });
    expect(mocks.writeFile).not.toHaveBeenCalled();
  });
});
