import type { SQLiteDatabase } from 'expo-sqlite';

import deviceBridge, {
  type DeviceAppBridge,
  type DiscoveredApp,
} from '@/engine/app-connector/native';
import {
  listDeepLinkTemplates,
  syncInstalledApps,
} from '@/engine/app-connector/registry';
import type { AppConnectorBridge, AppConnectorPorts } from '@/engine/app-connector/router';
import {
  isAppActionKind,
  type InstalledApp,
  type RegisteredApp,
} from '@/engine/app-connector/types';

const ACCESSIBILITY_KEY = 'app_connector.accessibility_fallback';

export type RefreshAppsResult =
  | { ok: true; apps: RegisteredApp[] }
  | { ok: false; code: string; message: string };

function toInstalledApp(app: DiscoveredApp): InstalledApp {
  const actions = app.actions.filter(isAppActionKind);

  if (!actions.includes('launch')) {
    actions.push('launch');
  }

  return {
    packageName: app.packageName,
    appName: app.appName,
    category: app.category,
    actions,
    iconUri: app.iconUri,
    systemApp: app.systemApp,
  };
}

/**
 * One discovery pass: ask Android for launchable apps, then merge the result
 * into the allowlist. Discovery never enables an app or grants an action.
 */
export async function refreshInstalledApps(
  db: SQLiteDatabase,
  userId: number,
  bridge: DeviceAppBridge = deviceBridge
): Promise<RefreshAppsResult> {
  const discovered = await bridge.listInstalledApps();

  if (!discovered.ok) {
    return { ok: false, code: discovered.error.code, message: discovered.error.message };
  }

  const apps = discovered.data
    .filter((app) => app.packageName && app.appName)
    .map(toInstalledApp);

  return { ok: true, apps: await syncInstalledApps(db, userId, apps) };
}

export function toRouterBridge(bridge: DeviceAppBridge): AppConnectorBridge {
  return {
    async resolveIntent(spec) {
      const result = await bridge.resolveIntent(spec);
      return result.ok
        ? { ok: true, resolution: result.data }
        : { ok: false, code: result.error.code, message: result.error.message };
    },
    async sendIntent(spec) {
      const result = await bridge.sendIntent(spec);
      return result.ok
        ? { ok: true, resolution: result.data }
        : { ok: false, code: result.error.code, message: result.error.message };
    },
  };
}

export async function loadAccessibilityFallback(db: SQLiteDatabase): Promise<boolean> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM permission_state WHERE key = ?',
    ACCESSIBILITY_KEY
  );

  return row?.value === '1';
}

export async function saveAccessibilityFallback(
  db: SQLiteDatabase,
  enabled: boolean,
  now = Date.now()
): Promise<void> {
  await db.runAsync(
    `INSERT INTO permission_state (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ACCESSIBILITY_KEY,
    enabled ? '1' : '0',
    now
  );
}

export async function buildAppConnectorPorts(
  db: SQLiteDatabase,
  userId: number,
  options: { bridge?: DeviceAppBridge; templates?: AppConnectorPorts['templates'] } = {}
): Promise<AppConnectorPorts> {
  const bridge = options.bridge ?? deviceBridge;
  const accessibilityFallbackEnabled = await loadAccessibilityFallback(db);
  const [templates, accessibility] = await Promise.all([
    options.templates
      ? Promise.resolve(options.templates)
      : listDeepLinkTemplates(db, userId),
    accessibilityFallbackEnabled
      ? bridge.isAccessibilityFallbackAvailable()
      : Promise.resolve({ ok: true as const, data: false }),
  ]);

  return {
    bridge: toRouterBridge(bridge),
    templates,
    accessibilityFallbackEnabled,
    accessibilityServiceAvailable: accessibility.ok ? accessibility.data : false,
  };
}

export async function openAccessibilitySettings(
  bridge: DeviceAppBridge = deviceBridge
): Promise<boolean> {
  const result = await bridge.openAccessibilitySettings();
  return result.ok && result.data;
}
