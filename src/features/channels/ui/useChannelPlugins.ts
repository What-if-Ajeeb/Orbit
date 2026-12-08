import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo } from 'react';

import { usePluginSnapshot } from '@/features/plugins';
import { isInstalledPluginStatus } from '@/engine/plugins/status';

export type ChannelPluginOption = {
  id: string;
  name: string;
  icon: keyof typeof Ionicons.glyphMap;
};

export function pluginIcon(
  name: string | null | undefined
): keyof typeof Ionicons.glyphMap {
  const glyphMap = Ionicons.glyphMap as Record<string, unknown> | undefined;

  return name && glyphMap && name in glyphMap
    ? (name as keyof typeof Ionicons.glyphMap)
    : 'extension-puzzle-outline';
}

/** Installed plugins that can label a channel, deduplicated by plugin id. */
export function useChannelPlugins(): ChannelPluginOption[] {
  const snapshot = usePluginSnapshot();

  return useMemo(() => {
    const options = new Map<string, ChannelPluginOption>();

    for (const summary of snapshot.summaries ?? []) {
      const pluginId = summary.manifest.pluginId;

      if (
        options.has(pluginId) ||
        summary.legacy ||
        !isInstalledPluginStatus(summary.status)
      ) {
        continue;
      }

      options.set(pluginId, {
        id: pluginId,
        name: summary.manifest.name,
        icon: pluginIcon(summary.manifest.icon),
      });
    }

    return [...options.values()].sort((left, right) =>
      left.name.localeCompare(right.name)
    );
  }, [snapshot.summaries]);
}
