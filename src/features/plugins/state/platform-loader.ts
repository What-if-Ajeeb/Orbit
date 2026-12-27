import type {
  PluginPlatformOptions,
  PluginPlatformRuntime,
} from '@/engine/plugins/platform';

/**
 * Loads the plugin platform only after the app has painted. Keeping the dynamic
 * import behind this helper prevents the platform graph from evaluating during
 * the first render while still giving tests a small seam to replace.
 */
export async function loadPluginPlatform(
  options: PluginPlatformOptions
): Promise<PluginPlatformRuntime> {
  const { initializePluginPlatform } = await import('@/engine/plugins/platform');
  return initializePluginPlatform(options);
}
