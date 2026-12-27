import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import { installFailClosedMcpGate } from '@/engine/mcp/gate';
import type {
  PluginPlatformRuntime,
  PluginPlatformSnapshot,
} from '@/engine/plugins/platform';
import type { PluginPlatform } from '@/engine/plugins/types';
import { scheduleAfterPaint } from '@/shared/utils/afterPaint';
import { loadPluginPlatform } from '@/features/plugins/state/platform-loader';

type PluginPlatformContextValue = {
  platform: PluginPlatformRuntime | null;
  error: string | null;
};

const PluginPlatformContext =
  createContext<PluginPlatformContextValue | null>(null);

function platformName(): PluginPlatform {
  return Platform.OS === 'ios' || Platform.OS === 'android' || Platform.OS === 'web'
    ? Platform.OS
    : 'android';
}

const EMPTY_SNAPSHOT: PluginPlatformSnapshot = {
  version: 0,
  ready: false,
  error: null,
  summaries: [],
  stats: {
    total: 0,
    installed: 0,
    running: 0,
    enabled: 0,
    disabled: 0,
    available: 0,
    errors: 0,
    updates: 0,
    bootstrapMs: null,
    lastBootstrapError: null,
  },
  navigation: [],
  widgets: [],
  settingsSections: [],
  corePluginIds: [],
};

export const PLUGIN_PLATFORM_LOADING_MESSAGE =
  'The plugin platform is still starting. Try again in a moment.';

const subscribeToNothing = () => () => {};
const getEmptySnapshot = () => EMPTY_SNAPSHOT;

/**
 * Boots the plugin platform once per database and exposes it to the app.
 * The provider never blocks rendering: contribution hooks return empty lists
 * until bootstrap finishes, then re-render through useSyncExternalStore.
 *
 * The platform module is large and is loaded only after first paint. Until the
 * real runtime installs its MCP gate, tools stay fail-closed.
 */
export function PluginPlatformProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [error, setError] = useState<string | null>(null);
  const [platform, setPlatform] = useState<PluginPlatformRuntime | null>(null);

  useState(() => {
    installFailClosedMcpGate('The plugin platform is still starting.');
    return null;
  });

  useEffect(() => {
    let cancelled = false;

    const cancelScheduled = scheduleAfterPaint(() => {
      void (async () => {
        try {
          const runtime = await loadPluginPlatform({
            db,
            platform: platformName(),
          });

          if (cancelled) {
            return;
          }

          setPlatform(runtime);

          try {
            await runtime.initialize();

            if (!cancelled) {
              setError(runtime.getError());
            }
          } catch (bootError: unknown) {
            if (!cancelled) {
              setError(
                bootError instanceof Error
                  ? bootError.message
                  : 'The plugin platform could not start.'
              );
            }
          }
        } catch (loadError: unknown) {
          if (!cancelled) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : 'The plugin platform could not start.'
            );
          }
        }
      })();
    });

    return () => {
      cancelled = true;
      cancelScheduled();
    };
  }, [db]);

  const value = useMemo(() => ({ platform, error }), [platform, error]);

  return (
    <PluginPlatformContext.Provider value={value}>
      {children}
    </PluginPlatformContext.Provider>
  );
}

export function usePluginPlatform(): PluginPlatformRuntime | null {
  return useContext(PluginPlatformContext)?.platform ?? null;
}

export function usePluginPlatformError(): string | null {
  return useContext(PluginPlatformContext)?.error ?? null;
}

/** Snapshot of manifest contributions and plugin lifecycle state. */
export function usePluginSnapshot(): PluginPlatformSnapshot {
  const platform = useContext(PluginPlatformContext)?.platform ?? null;

  return useSyncExternalStore(
    platform?.subscribe ?? subscribeToNothing,
    platform?.getSnapshot ?? getEmptySnapshot,
    platform?.getSnapshot ?? getEmptySnapshot
  );
}

export function usePluginSummary(pluginId: string) {
  const snapshot = usePluginSnapshot();
  return (
    snapshot.summaries.find(
      (summary) => summary.manifest.pluginId === pluginId
    ) ?? null
  );
}
