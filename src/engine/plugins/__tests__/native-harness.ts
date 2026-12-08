import {
  CORE_PLUGIN_MANIFESTS,
  registerBuiltinImplementations,
} from '@/engine/plugins/builtins';
import { registerBundledCatalog } from '@/engine/plugins/catalog';
import { createHarness, type Harness } from '@/engine/plugins/__tests__/helpers';

/** Creates a registry harness with the five adopted core plugins ready. */
export async function createNativeHarness(
  options: Parameters<typeof createHarness>[0] = {}
): Promise<Harness> {
  const harness = createHarness(options);
  registerBundledCatalog(harness.registry);
  registerBuiltinImplementations(harness.registry);

  for (const manifest of CORE_PLUGIN_MANIFESTS) {
    await harness.registry.adopt(manifest, {
      trustLevel: 'official',
      source: 'builtin',
      status: 'running',
      enabled: true,
    });
  }

  return harness;
}
