import { useMemo } from 'react';

import { usePluginSnapshot } from '@/features/plugins';
import { agentToolRegistry } from '@/engine/ai/tool-registry';
import {
  buildPluginMentionCandidates,
  type PluginMentionCandidate,
} from '@/engine/plugins/mentions';

/**
 * Installed plugins that can contribute tools to a turn. The snapshot drives
 * re-renders on lifecycle changes; the registry scan keeps the list honest if
 * a plugin declares tools but has not registered one yet.
 */
export function usePluginMentions(): PluginMentionCandidate[] {
  const snapshot = usePluginSnapshot();

  return useMemo(
    () =>
      buildPluginMentionCandidates(
        snapshot.summaries ?? [],
        agentToolRegistry.definitions().map((definition) => definition.name)
      ),
    [snapshot.summaries]
  );
}
