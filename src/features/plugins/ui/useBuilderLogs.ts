import { useCallback, useEffect, useRef, useState } from 'react';

import { usePluginPlatform } from '@/features/plugins/state/context';
import type { BuilderLog } from '@/engine/plugins/builder';
import { clearBuilderLogs, loadBuilderLogs } from '@/engine/plugins/builder-store';

export type BuilderLogsState = {
  logs: BuilderLog[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  clear: () => Promise<void>;
};

export function useBuilderLogs(pluginId: string): BuilderLogsState {
  const platform = usePluginPlatform();
  const persistence = platform.persistence;
  const [logs, setLogs] = useState<BuilderLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const queryRef = useRef(pluginId);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    queryRef.current = pluginId;
  }, [pluginId]);

  // Serializes reads and clears so an in-flight reload can never repopulate
  // logs after a clear or overwrite a newer reload with stale data.
  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const result = queueRef.current.then(task, task);
    queueRef.current = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }, []);

  const reload = useCallback(async () => {
    const target = pluginId;

    return enqueue(async () => {
      try {
        const next = await loadBuilderLogs(persistence, target || undefined);

        if (mounted.current && queryRef.current === target) {
          setLogs(next);
          setError(null);
        }
      } catch (loadError) {
        if (mounted.current && queryRef.current === target) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Could not load builder logs.'
          );
        }
        throw loadError;
      } finally {
        if (mounted.current && queryRef.current === target) {
          setLoading(false);
        }
      }
    });
  }, [enqueue, persistence, pluginId]);

  useEffect(() => {
    void reload().catch((loadError: unknown) => {
      console.warn('Could not load builder logs.', loadError);
    });
  }, [reload]);

  const clear = useCallback(async () => {
    const target = pluginId;

    return enqueue(async () => {
      try {
        await clearBuilderLogs(persistence, target || undefined);

        if (mounted.current && queryRef.current === target) {
          setLogs([]);
          setError(null);
        }
      } catch (clearError) {
        if (mounted.current && queryRef.current === target) {
          setError(
            clearError instanceof Error
              ? clearError.message
              : 'Could not clear builder activity.'
          );
        }
        throw clearError;
      }
    });
  }, [enqueue, persistence, pluginId]);

  return { logs, loading, error, reload, clear };
}
