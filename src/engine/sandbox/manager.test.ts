import { describe, expect, it, vi } from 'vitest';

import { MobileSandboxManager } from '@/engine/sandbox/manager';
import {
  SandboxApprovalDeniedError,
  SandboxBridgeError,
  SandboxOperationDeniedError,
  type SandboxTransport,
} from '@/engine/sandbox/types';

vi.mock('expo-crypto', async () => {
  const { createHash } = await import('node:crypto');

  return {
    randomUUID: () => 'uuid-1',
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digestStringAsync: async (_algorithm: string, data: string) =>
      createHash('sha256').update(data, 'utf8').digest('hex'),
  };
});

function response<T>(id: string, result: T): string {
  return JSON.stringify({ id, ok: true, result });
}

const audit = {
  id: 'audit-1',
  at: 1,
  pluginId: 'local.reader',
  operation: 'file.read',
  decision: 'allow',
  reasonCode: 'allowed',
  permission: 'files.read',
  resourceHash: 'abc',
  bytes: 2,
  durationMs: 1,
  policyVersion: 2,
};

const description = {
  coreVersion: '0.2.0',
  policyVersion: 2,
  isolation: 'android-isolated-process',
  securityCapabilities: ['manifest-validation'],
  allowedOperations: ['file.read', 'file.stat', 'network.request'],
  permissions: ['files.read', 'sandbox.inspect'],
  execution: false as const,
  limits: {
    maxEnvelopeBytes: 65536,
    maxFileBytes: 262144,
    maxPathBytes: 1024,
    maxNetworkUrlBytes: 2048,
    maxRequestFields: 32,
    approvalTtlSeconds: 300,
  },
};

function makeTransport(overrides: Partial<SandboxTransport> = {}): SandboxTransport {
  return {
    async describe() {
      return response('1', description);
    },
    async validateManifest() {
      return response('2', {
        ok: true,
        errors: [],
        policyVersion: 2,
        audit,
      });
    },
    async checkPermission() {
      return response('3', {
        allowed: true,
        permission: 'files.read',
        declared: true,
        granted: true,
        approvalRequired: true,
        reason: 'files.read is declared, granted and approved.',
        reasonCode: 'allowed',
        policyVersion: 2,
        audit,
      });
    },
    async validatePath() {
      return response('4', {
        ok: true,
        normalizedPath: 'orbit/note.txt',
        errors: [],
        policyVersion: 2,
        audit,
      });
    },
    async validateNetwork() {
      return response('5', {
        ok: true,
        normalizedUrl: 'https://example.com',
        errors: [],
        policyVersion: 2,
        audit,
      });
    },
    async validateRequest() {
      return response('6', { ok: true, errors: [], policyVersion: 2, audit });
    },
    async authorizeOperation() {
      return response('7', {
        decision: 'allow',
        operation: 'file.read',
        permission: 'files.read',
        normalizedResource: 'orbit/note.txt',
        reason: 'Policy allowed the operation.',
        reasonCode: 'allowed',
        policyVersion: 2,
        limits: description.limits,
        audit,
      });
    },
    async readFile() {
      return response('8', {
        decision: 'allow',
        operation: 'file.read',
        permission: 'files.read',
        normalizedResource: 'orbit/note.txt',
        path: 'orbit/note.txt',
        content: 'hello',
        bytesRead: 5,
        reason: 'Policy allowed the read.',
        reasonCode: 'allowed',
        policyVersion: 2,
        limits: description.limits,
        audit,
      });
    },
    async writeFile() {
      return response('9', {
        decision: 'allow',
        operation: 'file.write',
        permission: 'files.write',
        normalizedResource: 'orbit/note.txt',
        path: 'orbit/note.txt',
        bytesWritten: 5,
        reason: 'Policy allowed the write.',
        reasonCode: 'allowed',
        policyVersion: 2,
        limits: description.limits,
        audit: { ...audit, operation: 'file.write', permission: 'files.write', bytes: 5 },
      });
    },
    async listFiles() {
      return response('10', {
        decision: 'allow',
        operation: 'file.list',
        permission: 'files.read',
        normalizedResource: 'orbit',
        path: 'orbit',
        entries: ['orbit/note.txt'],
        count: 1,
        truncated: false,
        maxDepth: 1,
        reason: 'Policy allowed the listing.',
        reasonCode: 'allowed',
        policyVersion: 2,
        limits: description.limits,
        audit: { ...audit, operation: 'file.list' },
      });
    },
    async statFile() {
      return response('11', {
        decision: 'allow',
        operation: 'file.stat',
        permission: 'files.read',
        normalizedResource: 'orbit/note.txt',
        path: 'orbit/note.txt',
        type: 'file',
        size: 5,
        modifiedAt: 1_700_000_000_000,
        reason: 'Policy allowed the stat.',
        reasonCode: 'allowed',
        policyVersion: 2,
        limits: description.limits,
        audit: { ...audit, operation: 'file.stat' },
      });
    },
    async searchFiles() {
      return response('12', {
        decision: 'allow',
        operation: 'file.search',
        permission: 'files.read',
        normalizedResource: 'orbit',
        path: 'orbit',
        matches: [{ path: 'orbit/note.txt', line: 1, text: 'hello' }],
        count: 1,
        truncated: false,
        reason: 'Policy allowed the search.',
        reasonCode: 'allowed',
        policyVersion: 2,
        limits: description.limits,
        audit: { ...audit, operation: 'file.search' },
      });
    },
    async networkFetch() {
      return response('13', {
        decision: 'allow',
        operation: 'network.request',
        permission: 'network.access',
        normalizedResource: 'https://example.com/path',
        url: 'https://example.com/path',
        status: 200,
        headers: { 'content-type': 'text/plain' },
        body: 'hello',
        bytesRead: 5,
        redirects: 0,
        reason: 'Permission, approval, URL and address policy allowed the fetch.',
        reasonCode: 'allowed',
        policyVersion: 2,
        limits: description.limits,
        audit: { ...audit, operation: 'network.request', permission: 'network.access' },
      });
    },
    async shutdown() {
      return response('14', { shutdown: true });
    },
    ...overrides,
  };
}

const manifest = {
  pluginId: 'local.reader',
  version: '1.0.0',
  permissions: ['files.read' as const, 'sandbox.inspect' as const],
};

describe('MobileSandboxManager', () => {
  it('describes a security-only policy', async () => {
    const manager = new MobileSandboxManager({ transport: makeTransport() });
    const result = await manager.initialize();

    expect(result.execution).toBe(false);
    expect(result.allowedOperations).toContain('file.read');
    expect(result.allowedOperations).not.toContain('push');
  });

  it('emits audit records for validation decisions', async () => {
    const transport = makeTransport();
    const manager = new MobileSandboxManager({ transport });
    const onAudit = vi.fn();
    manager.onAudit(onAudit);

    await manager.validateManifest(manifest);
    await manager.validatePath('orbit/note.txt');

    expect(onAudit).toHaveBeenCalledTimes(2);
    expect(onAudit).toHaveBeenCalledWith(audit);
  });

  it('requests fresh approval evidence before a mediated read', async () => {
    const transport = makeTransport();
    const readFile = vi.spyOn(transport, 'readFile');
    const requestApproval = vi.fn(async () => true);
    const manager = new MobileSandboxManager({
      transport,
      requestApproval,
      now: () => 1_000,
    });
    await manager.initialize();

    const approval = await manager.requestOperationApproval({
      pluginId: 'local.reader',
      trustLevel: 'local',
      permission: 'files.read',
      resource: 'orbit/note.txt',
      reason: 'Read a note.',
    });
    expect(approval).toEqual({
      permission: 'files.read',
      resource: 'orbit/note.txt',
      grantedAt: 1_000,
      expiresAt: 301_000,
      requestId: 'sandbox-approval-1000-uuid-1',
    });

    const result = await manager.readFile({
      pluginId: 'local.reader',
      manifest,
      path: 'orbit/note.txt',
      grantedPermissions: ['files.read'],
      approval,
    });

    expect(result.content).toBe('hello');
    expect(readFile).toHaveBeenCalledOnce();
    expect(JSON.parse(readFile.mock.calls[0][0])).toMatchObject({
      pluginId: 'local.reader',
      path: 'orbit/note.txt',
      approval,
    });
    expect(requestApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        pluginId: 'local.reader',
        permissions: ['files.read'],
        trustLevel: 'local',
        reason: expect.stringContaining('Target: orbit/note.txt'),
      })
    );

    const session = manager.getSnapshot().sessions[0];
    expect(session.status).toBe('allowed');
    expect(session.operation).toBe('file.read');
  });

  it('never calls native readFile when approval is denied', async () => {
    const transport = makeTransport();
    const readFile = vi.spyOn(transport, 'readFile');
    const manager = new MobileSandboxManager({
      transport,
      requestApproval: async () => false,
    });

    await expect(
      manager.requestOperationApproval({
        pluginId: 'local.reader',
        trustLevel: 'local',
        permission: 'files.read',
        resource: 'orbit/note.txt',
        reason: 'Read a note.',
      })
    ).rejects.toBeInstanceOf(SandboxApprovalDeniedError);
    expect(readFile).not.toHaveBeenCalled();
  });

  it('throws a structured error when Rust denies an operation', async () => {
    const transport = makeTransport({
      async readFile() {
        return response('8', {
          decision: 'deny',
          operation: 'file.read',
          permission: 'files.read',
          normalizedResource: null,
          reason: 'A fresh user approval is required for files.read.',
          reasonCode: 'approval_required',
          policyVersion: 2,
          limits: description.limits,
          audit: { ...audit, decision: 'deny', reasonCode: 'approval_required' },
        });
      },
    });
    const manager = new MobileSandboxManager({ transport });

    await expect(
      manager.readFile({
        pluginId: 'local.reader',
        manifest,
        path: 'orbit/note.txt',
        grantedPermissions: ['files.read'],
      })
    ).rejects.toBeInstanceOf(SandboxOperationDeniedError);
  });

  it('records a failed session when the native bridge rejects the call', async () => {
    const transport = makeTransport({
      async authorizeOperation() {
        return JSON.stringify({
          id: '7',
          ok: false,
          result: null,
          error: { code: 'native_failure', message: 'Native core failed.' },
        });
      },
    });
    const manager = new MobileSandboxManager({
      transport,
      now: () => 5000,
    });

    await expect(
      manager.authorizeOperation({
        manifest,
        operation: 'file.read',
        grantedPermissions: ['files.read'],
        resource: { path: 'orbit/note.txt' },
      })
    ).rejects.toBeInstanceOf(SandboxBridgeError);
    expect(manager.getSnapshot().sessions[0]).toMatchObject({
      status: 'failed',
      reasonCode: 'bridge_failure',
      finishedAt: 5000,
    });
  });

  it('mediates a write through the exact approval-bound request', async () => {
    const transport = makeTransport();
    const writeFile = vi.spyOn(transport, 'writeFile');
    const manager = new MobileSandboxManager({ transport, now: () => 2_000 });
    const approval = {
      permission: 'files.write',
      resource: `orbit/note.txt#${'a'.repeat(64)}`,
      grantedAt: 2_000,
      expiresAt: 302_000,
      requestId: 'sandbox-approval-2000-uuid-1',
    } as const;

    const result = await manager.writeFile({
      pluginId: 'local.reader',
      manifest,
      path: 'orbit/note.txt',
      content: 'hello',
      contentHash: 'a'.repeat(64),
      grantedPermissions: ['files.write'],
      approval,
    });

    expect(result.bytesWritten).toBe(5);
    expect(JSON.parse(writeFile.mock.calls[0][0])).toMatchObject({
      pluginId: 'local.reader',
      path: 'orbit/note.txt',
      content: 'hello',
      contentHash: 'a'.repeat(64),
      approval,
    });
    expect(manager.getSnapshot().sessions[0]).toMatchObject({
      operation: 'file.write',
      status: 'allowed',
    });
  });

  it('throws a structured error when Rust denies list, stat or search', async () => {
    const denied = (operation: string) =>
      response('deny', {
        decision: 'deny',
        operation,
        permission: 'files.read',
        normalizedResource: null,
        reason: 'A fresh user approval is required for files.read.',
        reasonCode: 'approval_required',
        policyVersion: 2,
        limits: description.limits,
        audit: { ...audit, decision: 'deny', reasonCode: 'approval_required' },
      });
    const transport = makeTransport({
      async listFiles() {
        return denied('file.list');
      },
      async statFile() {
        return denied('file.stat');
      },
      async searchFiles() {
        return denied('file.search');
      },
    });
    const manager = new MobileSandboxManager({ transport });

    await expect(
      manager.listFiles({
        pluginId: 'local.reader',
        manifest,
        path: 'orbit',
        grantedPermissions: ['files.read'],
      })
    ).rejects.toBeInstanceOf(SandboxOperationDeniedError);
    await expect(
      manager.statFile({
        pluginId: 'local.reader',
        manifest,
        path: 'orbit/note.txt',
        grantedPermissions: ['files.read'],
      })
    ).rejects.toBeInstanceOf(SandboxOperationDeniedError);
    await expect(
      manager.searchFiles({
        pluginId: 'local.reader',
        manifest,
        path: 'orbit',
        query: 'hello',
        grantedPermissions: ['files.read'],
      })
    ).rejects.toBeInstanceOf(SandboxOperationDeniedError);
  });

  it('caches the immutable policy description and limits', async () => {
    const transport = makeTransport();
    const describe = vi.spyOn(transport, 'describe');
    const manager = new MobileSandboxManager({ transport });

    const first = await manager.initialize();
    const second = await manager.initialize();

    expect(describe).toHaveBeenCalledOnce();
    expect(second).toEqual(first);
    expect(second.limits).toEqual(description.limits);
    // Callers get their own copy so one consumer cannot mutate the cache.
    expect(second).not.toBe(first);
    expect(second.limits).not.toBe(first.limits);
  });

  it('invalidates the cached policy and limits when policyVersion changes', async () => {
    let policyVersion = 2;
    const transport = makeTransport({
      async describe() {
        return response('1', {
          ...description,
          policyVersion,
          limits: {
            ...description.limits,
            approvalTtlSeconds: policyVersion === 2 ? 300 : 120,
          },
        });
      },
      async validatePath() {
        return response('4', {
          ok: true,
          normalizedPath: 'orbit/note.txt',
          errors: [],
          policyVersion,
          audit: { ...audit, policyVersion },
        });
      },
    });
    const describe = vi.spyOn(transport, 'describe');
    const manager = new MobileSandboxManager({ transport });

    expect((await manager.initialize()).limits.approvalTtlSeconds).toBe(300);

    policyVersion = 3;
    await manager.validatePath('orbit/note.txt');

    const refreshed = await manager.initialize();
    expect(describe).toHaveBeenCalledTimes(2);
    expect(refreshed.policyVersion).toBe(3);
    expect(refreshed.limits.approvalTtlSeconds).toBe(120);
  });

  it('memoizes manifest validation for the exact manifest and policy version', async () => {
    const transport = makeTransport();
    const validateManifest = vi.spyOn(transport, 'validateManifest');
    const manager = new MobileSandboxManager({ transport });
    const onAudit = vi.fn();
    manager.onAudit(onAudit);

    await manager.initialize();
    const first = await manager.validateManifest(manifest);
    const second = await manager.validateManifest({ ...manifest });

    expect(validateManifest).toHaveBeenCalledOnce();
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(second.audit).not.toBe(first.audit);
    // Each call still emits its audit record, even when the result is cached.
    expect(onAudit).toHaveBeenCalledTimes(2);

    await manager.validateManifest({ ...manifest, version: '2.0.0' });
    expect(validateManifest).toHaveBeenCalledTimes(2);
  });

  it('revalidates a memoized manifest after the policy version changes', async () => {
    let policyVersion = 2;
    const transport = makeTransport({
      async validateManifest() {
        return response('2', {
          ok: true,
          errors: [],
          policyVersion,
          audit: { ...audit, policyVersion },
        });
      },
      async validatePath() {
        return response('4', {
          ok: true,
          normalizedPath: 'orbit/note.txt',
          errors: [],
          policyVersion,
          audit: { ...audit, policyVersion },
        });
      },
    });
    const validateManifest = vi.spyOn(transport, 'validateManifest');
    const manager = new MobileSandboxManager({ transport });

    await manager.initialize();
    await manager.validateManifest(manifest);
    await manager.validateManifest(manifest);
    expect(validateManifest).toHaveBeenCalledOnce();

    policyVersion = 3;
    await manager.validatePath('orbit/note.txt');
    await manager.validateManifest(manifest);

    expect(validateManifest).toHaveBeenCalledTimes(2);
  });

  it('coalesces concurrent describe calls without sharing the result object', async () => {
    let resolveDescribe: ((value: string) => void) | undefined;
    const describe = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveDescribe = resolve;
        })
    );
    const manager = new MobileSandboxManager({
      transport: makeTransport({ describe }),
    });

    const first = manager.initialize();
    const second = manager.initialize();
    expect(describe).toHaveBeenCalledOnce();

    resolveDescribe?.(response('1', description));
    const [a, b] = await Promise.all([first, second]);

    expect(a).toEqual(description);
    expect(b).toEqual(description);
    expect(a).not.toBe(b);
    expect(a.limits).not.toBe(b.limits);
  });

  it('requests a fresh approval bound to the normalized URL before a GET fetch', async () => {
    const transport = makeTransport();
    const networkFetch = vi.spyOn(transport, 'networkFetch');
    const requestApproval = vi.fn(async () => true);
    const manager = new MobileSandboxManager({
      transport,
      requestApproval,
      now: () => 1_000,
    });
    const networkManifest = {
      ...manifest,
      permissions: ['network.access' as const],
    };

    const result = await manager.fetchUrl({
      pluginId: 'local.reader',
      manifest: networkManifest,
      url: 'HTTPS://Example.com/path',
      grantedPermissions: ['network.access'],
    });

    expect(result.decision).toBe('allow');
    expect(result.body).toBe('hello');
    expect(requestApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        permissions: ['network.access'],
        reason: expect.stringContaining('Target: https://example.com'),
      })
    );

    const envelope = JSON.parse(networkFetch.mock.calls[0][0]);
    expect(envelope).toMatchObject({
      pluginId: 'local.reader',
      url: 'https://example.com',
      method: 'GET',
      approval: {
        permission: 'network.access',
        resource: 'https://example.com',
      },
      manifest: { networkAllowlist: ['example.com'] },
    });
    expect(manager.getSnapshot().sessions[0]).toMatchObject({
      operation: 'network.request',
      status: 'allowed',
    });
  });

  it('binds a non-GET approval to the URL and SHA-256 of the body', async () => {
    const transport = makeTransport({
      async validateNetwork() {
        return response('5', {
          ok: true,
          normalizedUrl: 'https://example.com/items',
          errors: [],
          policyVersion: 2,
          audit,
        });
      },
    });
    const networkFetch = vi.spyOn(transport, 'networkFetch');
    const requestApproval = vi.fn(async () => true);
    const manager = new MobileSandboxManager({
      transport,
      requestApproval,
      now: () => 1_000,
    });
    const body = 'hello';
    /** SHA-256 of "hello". */
    const bodyHash =
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';

    await manager.fetchUrl({
      pluginId: 'local.reader',
      manifest: { ...manifest, permissions: ['network.access'] },
      url: 'https://example.com/items',
      method: 'post',
      body,
      grantedPermissions: ['network.access'],
    });

    expect(requestApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        permissions: ['network.access'],
        reason: expect.stringContaining(
          `Target: https://example.com/items#${bodyHash}`
        ),
      })
    );

    const envelope = JSON.parse(networkFetch.mock.calls[0][0]);
    expect(envelope).toMatchObject({
      url: 'https://example.com/items',
      method: 'POST',
      body,
      approval: {
        permission: 'network.access',
        resource: `https://example.com/items#${bodyHash}`,
      },
    });
  });

  it('refuses an approval bound to another URL without calling native fetch', async () => {
    const transport = makeTransport();
    const networkFetch = vi.spyOn(transport, 'networkFetch');
    const manager = new MobileSandboxManager({ transport });

    await expect(
      manager.fetchUrl({
        pluginId: 'local.reader',
        manifest: manifest,
        url: 'https://example.com',
        grantedPermissions: ['network.access'],
        approval: {
          permission: 'network.access',
          resource: 'https://example.com/other',
          grantedAt: 1,
          expiresAt: 2,
        },
      })
    ).rejects.toMatchObject({ reasonCode: 'approval_resource_mismatch' });
    expect(networkFetch).not.toHaveBeenCalled();
  });

  it('never fetches a URL the policy rejects', async () => {
    const transport = makeTransport({
      async validateNetwork() {
        return response('5', {
          ok: false,
          normalizedUrl: null,
          errors: ['private_host_not_allowed: Private hosts are not allowed.'],
          policyVersion: 2,
          audit: { ...audit, decision: 'deny', operation: 'network.validate' },
        });
      },
    });
    const networkFetch = vi.spyOn(transport, 'networkFetch');
    const requestApproval = vi.fn(async () => true);
    const manager = new MobileSandboxManager({ transport, requestApproval });

    await expect(
      manager.fetchUrl({
        pluginId: 'local.reader',
        manifest: manifest,
        url: 'https://127.0.0.1/',
        grantedPermissions: ['network.access'],
      })
    ).rejects.toBeInstanceOf(SandboxOperationDeniedError);
    expect(requestApproval).not.toHaveBeenCalled();
    expect(networkFetch).not.toHaveBeenCalled();
  });

  it('throws a structured error when Rust denies the fetch', async () => {
    const transport = makeTransport({
      async networkFetch() {
        return response('13', {
          decision: 'deny',
          operation: 'network.request',
          permission: 'network.access',
          normalizedResource: 'https://example.com',
          reason: 'A fresh user approval is required for network.access.',
          reasonCode: 'approval_required',
          policyVersion: 2,
          limits: description.limits,
          audit: {
            ...audit,
            decision: 'deny',
            operation: 'network.request',
            permission: 'network.access',
            reasonCode: 'approval_required',
          },
        });
      },
    });
    const manager = new MobileSandboxManager({
      transport,
      requestApproval: async () => true,
    });

    await expect(
      manager.fetchUrl({
        pluginId: 'local.reader',
        manifest: manifest,
        url: 'https://example.com',
        grantedPermissions: ['network.access'],
      })
    ).rejects.toBeInstanceOf(SandboxOperationDeniedError);
    expect(manager.getSnapshot().sessions[0]).toMatchObject({
      operation: 'network.request',
      status: 'denied',
    });
  });

  it('never caches approval-dependent evidence', async () => {
    const requestApproval = vi.fn(async () => true);
    const manager = new MobileSandboxManager({
      transport: makeTransport(),
      requestApproval,
      now: () => 1_000,
    });
    const input = {
      pluginId: 'local.reader',
      trustLevel: 'local' as const,
      permission: 'files.read' as const,
      resource: 'orbit/note.txt',
      reason: 'Read a note.',
    };

    await manager.requestOperationApproval(input);
    await manager.requestOperationApproval(input);

    expect(requestApproval).toHaveBeenCalledTimes(2);
  });
});
