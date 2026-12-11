import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-perf' }));

import { MobileSandboxManager } from './manager';
import type { SandboxAuditRecord, SandboxTransport } from './types';

/**
 * Times the TypeScript orchestration layer (session bookkeeping, JSON parsing,
 * report shaping) against a fake transport. Native/Rust time lives in the
 * criterion benches under sandbox-core/benches.
 *
 * Skipped by default; run with:
 *   SANDBOX_PERF=1 npx vitest run src/engine/sandbox/manager.perf.test.ts
 */

function audit(): SandboxAuditRecord {
  return {
    id: 'audit-perf',
    at: 0,
    pluginId: 'orbit.perf',
    operation: 'file.read',
    decision: 'allow',
    reasonCode: 'allowed',
    permission: 'files.read',
    resourceHash: 'hash',
    bytes: 0,
    durationMs: 0,
    policyVersion: 1,
  };
}

const reply = (result: unknown) => JSON.stringify({ id: 'perf', ok: true, result });

const limits = {
  maxEnvelopeBytes: 65_536,
  maxFileBytes: 262_144,
  maxPathBytes: 1_024,
  maxNetworkUrlBytes: 2_048,
  maxRequestFields: 32,
  approvalTtlSeconds: 120,
};

const transport: SandboxTransport = {
  describe: async () =>
    reply({
      coreVersion: '0.1.0',
      policyVersion: 1,
      isolation: 'android-isolated-process',
      securityCapabilities: ['manifest-validation'],
      allowedOperations: ['file.read'],
      permissions: ['files.read'],
      execution: false,
      limits,
    }),
  validateManifest: async () => reply({ ok: true, errors: [], policyVersion: 1, audit: audit() }),
  checkPermission: async () =>
    reply({
      allowed: true,
      permission: 'files.read',
      declared: true,
      granted: true,
      approvalRequired: false,
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      audit: audit(),
    }),
  validatePath: async () =>
    reply({
      ok: true,
      normalizedPath: 'sandbox/notes/readme.txt',
      errors: [],
      policyVersion: 1,
      audit: audit(),
    }),
  validateNetwork: async () =>
    reply({
      ok: true,
      normalizedUrl: 'https://example.com/api',
      errors: [],
      policyVersion: 1,
      audit: audit(),
    }),
  validateRequest: async () => reply({ ok: true, errors: [], policyVersion: 1, audit: audit() }),
  authorizeOperation: async () =>
    reply({
      decision: 'allow',
      operation: 'file.read',
      permission: 'files.read',
      normalizedResource: 'sandbox/notes/readme.txt',
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      limits,
      audit: audit(),
    }),
  readFile: async () =>
    reply({
      decision: 'allow',
      operation: 'file.read',
      permission: 'files.read',
      normalizedResource: 'sandbox/notes/readme.txt',
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      limits,
      audit: audit(),
      content: 'hello',
      bytesRead: 5,
    }),
  writeFile: async () =>
    reply({
      decision: 'allow',
      operation: 'file.write',
      permission: 'files.write',
      normalizedResource: 'sandbox/notes/readme.txt',
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      limits,
      audit: audit(),
      path: 'sandbox/notes/readme.txt',
      bytesWritten: 5,
    }),
  listFiles: async () =>
    reply({
      decision: 'allow',
      operation: 'file.list',
      permission: 'files.read',
      normalizedResource: 'sandbox/notes',
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      limits,
      audit: audit(),
      path: 'sandbox/notes',
      entries: ['sandbox/notes/readme.txt'],
      count: 1,
      truncated: false,
      maxDepth: 1,
    }),
  statFile: async () =>
    reply({
      decision: 'allow',
      operation: 'file.stat',
      permission: 'files.read',
      normalizedResource: 'sandbox/notes/readme.txt',
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      limits,
      audit: audit(),
      path: 'sandbox/notes/readme.txt',
      type: 'file',
      size: 5,
      modifiedAt: 0,
    }),
  searchFiles: async () =>
    reply({
      decision: 'allow',
      operation: 'file.search',
      permission: 'files.read',
      normalizedResource: 'sandbox/notes',
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      limits,
      audit: audit(),
      path: 'sandbox/notes',
      matches: [{ path: 'sandbox/notes/readme.txt', line: 1, text: 'hello' }],
      count: 1,
      truncated: false,
    }),
  networkFetch: async () =>
    reply({
      decision: 'allow',
      operation: 'network.request',
      permission: 'network.access',
      normalizedResource: 'https://example.com/api',
      reason: '',
      reasonCode: 'allowed',
      policyVersion: 1,
      limits,
      audit: audit(),
      url: 'https://example.com/api',
      status: 200,
      headers: {},
      body: 'hello',
      bytesRead: 5,
      redirects: 0,
    }),
  shutdown: async () => reply({}),
};

const manager = new MobileSandboxManager({
  transport,
  requestApproval: async () => true,
  now: () => 1,
});

function percentile(samples: number[], p: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

async function measure(run: () => Promise<unknown>, iterations = 200): Promise<string> {
  const samples: number[] = [];

  for (let index = 0; index < iterations; index += 1) {
    const started = performance.now();
    await run();
    samples.push(performance.now() - started);
  }

  return `p50=${percentile(samples, 50).toFixed(3)}ms p95=${percentile(samples, 95).toFixed(3)}ms`;
}

describe.skipIf(process.env.SANDBOX_PERF !== '1')('sandbox manager performance', () => {
  it('reports p50/p95 for the orchestration layer', async () => {
    const results = {
      initialize: await measure(() => manager.initialize()),
      validatePath: await measure(() => manager.validatePath('sandbox/notes/readme.txt')),
      validateNetwork: await measure(() => manager.validateNetwork('https://example.com/api')),
    };

    console.log('sandbox manager perf:', results);
    expect(Object.keys(results)).toHaveLength(3);
  });
});
