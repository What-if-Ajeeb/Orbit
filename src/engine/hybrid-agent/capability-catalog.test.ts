import { afterEach, describe, expect, it, vi } from 'vitest';

import { agentToolRegistry } from '@/engine/ai/tool-registry';
import { buildCapabilityCatalog, findCapability, isSensitiveCapability } from '@/engine/hybrid-agent/capability-catalog';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'catalog-test-uuid' }));

const PROBE_NAMES = ['google_catalog_probe', 'slack_catalog_probe'];

afterEach(() => {
  for (const name of PROBE_NAMES) {
    agentToolRegistry.unregister(name);
  }
});

describe('hybrid capability catalog', () => {
  it('marks local calendar deletion as high risk', () => {
    agentToolRegistry.register(
      {
        definition: {
          name: 'calendar_delete',
          description: 'Probe',
          parameters: { type: 'object', properties: {} },
        },
        meta: { source: 'builtin' },
        execute: async () => ({ content: '', trace: '' }),
      },
      { replace: true }
    );

    try {
      const catalog = buildCapabilityCatalog();

      expect(findCapability(catalog, 'calendar_delete')).toMatchObject({
        kind: 'builtin',
        riskHint: 'high',
      });
    } finally {
      agentToolRegistry.unregister('calendar_delete');
    }
  });

  it('preserves connection provenance and marks all account tools sensitive', () => {
    for (const name of PROBE_NAMES) {
      agentToolRegistry.register(
        {
          definition: { name, description: 'Probe', parameters: { type: 'object', properties: {} } },
          meta: { source: 'connection', pluginId: 'connection.probe' },
          execute: async () => ({ content: '', trace: '' }),
        },
        { replace: true }
      );
    }

    const catalog = buildCapabilityCatalog();

    for (const name of PROBE_NAMES) {
      expect(findCapability(catalog, name)).toMatchObject({
        kind: 'connection',
        sensitive: true,
      });
      expect(isSensitiveCapability(name)).toBe(true);
    }
  });
});

describe('capability catalog grants', () => {
  const NAME = 'grant_probe';

  const registerProbe = () =>
    agentToolRegistry.register(
      {
        definition: { name: NAME, description: 'Probe', parameters: { type: 'object', properties: {} } },
        meta: { source: 'builtin' },
        execute: async () => ({ content: '', trace: '' }),
      },
      { replace: true }
    );

  it('omits a tool whose only grant is revoked or expired', () => {
    registerProbe();

    try {
      const now = Date.now();

      expect(findCapability(buildCapabilityCatalog({ grants: [{ toolName: NAME }] }), NAME)).not.toBeNull();
      expect(
        findCapability(buildCapabilityCatalog({ grants: [{ toolName: NAME, status: 'revoked' }] }), NAME)
      ).toBeNull();
      expect(
        findCapability(buildCapabilityCatalog({ grants: [{ toolName: NAME, expiresAt: now - 1_000 }] }), NAME)
      ).toBeNull();
      expect(
        findCapability(buildCapabilityCatalog({ grants: [{ toolName: NAME, expiresAt: now + 60_000 }] }), NAME)
      ).not.toBeNull();
    } finally {
      agentToolRegistry.unregister(NAME);
    }
  });

  it('keeps a tool when a later grant for it is still active', () => {
    registerProbe();

    try {
      const now = Date.now();
      const catalog = buildCapabilityCatalog({
        grants: [
          { toolName: NAME, status: 'revoked' },
          { toolName: NAME, expiresAt: now - 1_000 },
          { toolName: NAME, expiresAt: now + 60_000 },
        ],
      });

      expect(findCapability(catalog, NAME)).not.toBeNull();
    } finally {
      agentToolRegistry.unregister(NAME);
    }
  });
});
