import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';

import {
  getRegistryLastSync,
  listRegisteredApps,
  setActionGrant,
  setAppAliases,
  setAppEnabled,
} from '@/engine/app-connector/registry';
import {
  buildAppConnectorPorts,
  loadAccessibilityFallback,
  openAccessibilitySettings,
  refreshInstalledApps,
  saveAccessibilityFallback,
} from '@/engine/app-connector/service';
import { routeAppAction } from '@/engine/app-connector/router';
import type {
  AppActionInput,
  AppActionKind,
  AppRouteResult,
  RegisteredApp,
} from '@/engine/app-connector/types';
import { useSession } from '@/platform/auth/context';

export type AppRegistryState = {
  apps: RegisteredApp[];
  loading: boolean;
  syncing: boolean;
  error: string | null;
  lastSync: number | null;
  accessibilityFallback: boolean;
  reload: () => Promise<void>;
  sync: () => Promise<void>;
  toggle: (app: RegisteredApp, enabled: boolean) => Promise<void>;
  grant: (app: RegisteredApp, action: AppActionKind, granted: boolean) => Promise<void>;
  rename: (app: RegisteredApp, aliases: string[]) => Promise<void>;
  setAccessibilityFallback: (enabled: boolean) => Promise<void>;
  dryRun: (input: AppActionInput) => Promise<AppRouteResult>;
};

/**
 * Loads the persisted app allowlist and exposes the bounded mutations the
 * screen needs. Discovery is explicit: it runs only when the person asks for
 * a refresh, never on every render or in the background.
 */
export function useAppRegistry(): AppRegistryState {
  const db = useSQLiteContext();
  const { user } = useSession();
  const [apps, setApps] = useState<RegisteredApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [accessibilityFallback, setAccessibility] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const reload = useCallback(async () => {
    setLoading(true);
    setReloadKey((key) => key + 1);
  }, []);

  useEffect(() => {
    let active = true;

    void (async () => {
      if (!user) {
        return;
      }

      try {
        const [nextApps, nextSync, accessibility] = await Promise.all([
          listRegisteredApps(db, user.id),
          getRegistryLastSync(db, user.id),
          loadAccessibilityFallback(db),
        ]);

        if (!active) return;
        setApps(nextApps);
        setLastSync(nextSync);
        setAccessibility(accessibility);
        setError(null);
      } catch (loadError) {
        if (!active) return;
        setError(
          loadError instanceof Error ? loadError.message : 'Could not load your connected apps.'
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [db, reloadKey, user]);

  const sync = useCallback(async () => {
    if (!user || syncing) return;
    setSyncing(true);
    setError(null);

    try {
      const result = await refreshInstalledApps(db, user.id);

      if (!result.ok) {
        setError(result.message);
        return;
      }

      setApps(result.apps);
      setLastSync(await getRegistryLastSync(db, user.id));
    } catch (syncError) {
      setError(
        syncError instanceof Error ? syncError.message : 'Could not read installed apps.'
      );
    } finally {
      setSyncing(false);
      setLoading(false);
    }
  }, [db, syncing, user]);

  const toggle = useCallback(
    async (app: RegisteredApp, enabled: boolean) => {
      if (!user) return;
      const next = await setAppEnabled(db, user.id, app.packageName, enabled);
      if (next) {
        setApps((current) =>
          current.map((entry) => (entry.packageName === next.packageName ? next : entry))
        );
      }
    },
    [db, user]
  );

  const grant = useCallback(
    async (app: RegisteredApp, action: AppActionKind, granted: boolean) => {
      if (!user) return;
      const next = await setActionGrant(db, user.id, app.packageName, action, granted);
      if (next) {
        setApps((current) =>
          current.map((entry) => (entry.packageName === next.packageName ? next : entry))
        );
      }
    },
    [db, user]
  );

  const rename = useCallback(
    async (app: RegisteredApp, aliases: string[]) => {
      if (!user) return;
      const next = await setAppAliases(db, user.id, app.packageName, aliases);
      if (next) {
        setApps((current) =>
          current.map((entry) => (entry.packageName === next.packageName ? next : entry))
        );
      }
    },
    [db, user]
  );

  const setAccessibilityFallback = useCallback(
    async (enabled: boolean) => {
      await saveAccessibilityFallback(db, enabled);
      setAccessibility(enabled);

      if (enabled) {
        await openAccessibilitySettings();
      }
    },
    [db]
  );

  const dryRun = useCallback(
    async (input: AppActionInput): Promise<AppRouteResult> => {
      if (!user) {
        return { ok: false, code: 'native_unavailable', message: 'Sign in first.' };
      }

      const ports = await buildAppConnectorPorts(db, user.id);
      return routeAppAction(ports, apps, input);
    },
    [apps, db, user]
  );

  return {
    apps,
    loading,
    syncing,
    error,
    lastSync,
    accessibilityFallback,
    reload,
    sync,
    toggle,
    grant,
    rename,
    setAccessibilityFallback,
    dryRun,
  };
}
