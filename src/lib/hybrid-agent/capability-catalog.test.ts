import { afterEach, describe, expect, it, vi } from 'vitest';

import { agentToolRegistry } from '../ai/tool-registry';
import { buildCapabilityCatalog, findCapability, isSensitiveCapability } from './capability-catalog';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'catalog-test-uuid' }));

const PROBE_NAMES = ['google_catalog_probe', 'slack_catalog_probe'];

afterEach(() => {
  for (const name of PROBE_NAMES) {
    agentToolRegistry.unregister(name);
  }
});

describe('hybrid capability catalog', () => {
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
