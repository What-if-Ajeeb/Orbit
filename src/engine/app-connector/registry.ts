import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';

import {
  isAppActionKind,
  type AppActionKind,
  type DeepLinkTemplate,
  type InstalledApp,
  type RegisteredApp,
} from './types';

type AppRegistryRow = {
  user_id: number;
  package_name: string;
  app_name: string;
  category: string;
  supported_actions: string;
  granted_actions: string;
  aliases: string;
  icon_uri: string | null;
  enabled: number;
  available: number;
  system_app: number;
  last_seen_at: number;
  created_at: number;
};

type DeepLinkRow = {
  id: string;
  package_name: string;
  action: string;
  template: string;
  enabled: number;
};

const NON_SENSITIVE_ACTIONS: ReadonlySet<AppActionKind> = new Set(['launch', 'open_url']);
const MAX_ALIASES = 5;
const MAX_ALIAS_LENGTH = 40;

function parseActionList(raw: string): AppActionKind[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter(isAppActionKind) : [];
  } catch {
    return [];
  }
}

function parseAliasList(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string').slice(0, MAX_ALIASES)
      : [];
  } catch {
    return [];
  }
}

function uniqueActions(values: readonly AppActionKind[]): AppActionKind[] {
  return Array.from(new Set(values));
}

function toRegisteredApp(row: AppRegistryRow): RegisteredApp {
  return {
    packageName: row.package_name,
    appName: row.app_name,
    category: row.category,
    actions: parseActionList(row.supported_actions),
    grantedActions: parseActionList(row.granted_actions),
    aliases: parseAliasList(row.aliases),
    iconUri: row.icon_uri,
    systemApp: row.system_app === 1,
    enabled: row.enabled === 1,
    available: row.available === 1,
    lastSeenAt: row.last_seen_at,
  };
}

async function rowsForUser(db: SQLiteDatabase, userId: number): Promise<AppRegistryRow[]> {
  return db.getAllAsync<AppRegistryRow>(
    'SELECT * FROM app_registry WHERE user_id = ?',
    userId
  );
}

/**
 * Merges one PackageManager scan into the registry.
 *
 * Discovery can never enable an app or grant an action: an existing row keeps
 * its enabled flag, aliases and grants (grants are intersected with what the app
 * still supports), and a new row starts disabled. Apps missing from the scan are
 * marked unavailable instead of deleted, so an uninstall does not erase the
 * person's aliases and a reinstall restores them.
 */
export async function syncInstalledApps(
  db: SQLiteDatabase,
  userId: number,
  apps: readonly InstalledApp[],
  now = Date.now()
): Promise<RegisteredApp[]> {
  await runInTransaction(db, async () => {
    const existing = new Map(
      (await rowsForUser(db, userId)).map((row) => [row.package_name, row])
    );

    // Everything not seen in this scan stays in the table (aliases and grants
    // survive an uninstall) but is marked unavailable.
    await db.runAsync(
      'UPDATE app_registry SET available = 0, updated_at = ? WHERE user_id = ?',
      now,
      userId
    );

    for (const app of apps) {
      const prior = existing.get(app.packageName);
      const supported = uniqueActions(app.actions);
      const priorGrants = prior ? parseActionList(prior.granted_actions) : [];
      const granted = priorGrants.filter((action) => supported.includes(action));
      const aliases = prior ? parseAliasList(prior.aliases) : [];
      const enabled = prior?.enabled === 1 ? 1 : 0;

      await db.runAsync(
        `INSERT INTO app_registry
          (user_id, package_name, app_name, category, supported_actions, granted_actions,
           aliases, icon_uri, enabled, available, system_app, last_seen_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(user_id, package_name) DO UPDATE SET
           app_name = excluded.app_name,
           category = excluded.category,
           supported_actions = excluded.supported_actions,
           granted_actions = excluded.granted_actions,
           icon_uri = COALESCE(excluded.icon_uri, app_registry.icon_uri),
           available = 1,
           system_app = excluded.system_app,
           last_seen_at = excluded.last_seen_at,
           updated_at = excluded.updated_at`,
        userId,
        app.packageName,
        app.appName,
        app.category,
        JSON.stringify(supported),
        JSON.stringify(granted),
        JSON.stringify(aliases),
        app.iconUri,
        enabled,
        app.systemApp ? 1 : 0,
        now,
        prior?.created_at ?? now,
        now
      );
    }
  });

  return listRegisteredApps(db, userId);
}

export async function listRegisteredApps(
  db: SQLiteDatabase,
  userId: number
): Promise<RegisteredApp[]> {
  const rows = await db.getAllAsync<AppRegistryRow>(
    `SELECT * FROM app_registry WHERE user_id = ?
     ORDER BY enabled DESC, available DESC, app_name COLLATE NOCASE ASC`,
    userId
  );

  return rows.map(toRegisteredApp);
}

export async function getRegisteredApp(
  db: SQLiteDatabase,
  userId: number,
  packageName: string
): Promise<RegisteredApp | null> {
  const row = await db.getFirstAsync<AppRegistryRow>(
    'SELECT * FROM app_registry WHERE user_id = ? AND package_name = ?',
    userId,
    packageName
  );

  return row ? toRegisteredApp(row) : null;
}

export async function getRegistryLastSync(
  db: SQLiteDatabase,
  userId: number
): Promise<number | null> {
  const row = await db.getFirstAsync<{ last_sync: number | null }>(
    'SELECT MAX(last_seen_at) AS last_sync FROM app_registry WHERE user_id = ?',
    userId
  );

  return row?.last_sync ?? null;
}

/** Enabling grants only the non-sensitive actions; everything else stays denied. */
export async function setAppEnabled(
  db: SQLiteDatabase,
  userId: number,
  packageName: string,
  enabled: boolean,
  now = Date.now()
): Promise<RegisteredApp | null> {
  const app = await getRegisteredApp(db, userId, packageName);

  if (!app) {
    return null;
  }

  const granted = enabled
    ? uniqueActions([
        ...app.grantedActions,
        ...app.actions.filter((action) => NON_SENSITIVE_ACTIONS.has(action)),
      ])
    : [];

  await db.runAsync(
    'UPDATE app_registry SET enabled = ?, granted_actions = ?, updated_at = ? WHERE user_id = ? AND package_name = ?',
    enabled ? 1 : 0,
    JSON.stringify(granted),
    now,
    userId,
    packageName
  );

  return getRegisteredApp(db, userId, packageName);
}

/** Grants or revokes one capability. Non-sensitive actions cannot be revoked. */
export async function setActionGrant(
  db: SQLiteDatabase,
  userId: number,
  packageName: string,
  action: AppActionKind,
  granted: boolean,
  now = Date.now()
): Promise<RegisteredApp | null> {
  const app = await getRegisteredApp(db, userId, packageName);

  if (!app || !app.enabled || !app.actions.includes(action)) {
    return null;
  }

  if (NON_SENSITIVE_ACTIONS.has(action) && !granted) {
    return app;
  }

  const next = granted
    ? uniqueActions([...app.grantedActions, action])
    : app.grantedActions.filter((entry) => entry !== action);

  await db.runAsync(
    'UPDATE app_registry SET granted_actions = ?, updated_at = ? WHERE user_id = ? AND package_name = ?',
    JSON.stringify(next),
    now,
    userId,
    packageName
  );

  return getRegisteredApp(db, userId, packageName);
}

export async function setAppAliases(
  db: SQLiteDatabase,
  userId: number,
  packageName: string,
  aliases: readonly string[],
  now = Date.now()
): Promise<RegisteredApp | null> {
  const cleaned = Array.from(
    new Set(
      aliases
        .map((alias) => alias.trim().slice(0, MAX_ALIAS_LENGTH))
        .filter((alias) => alias.length > 0)
    )
  ).slice(0, MAX_ALIASES);

  await db.runAsync(
    'UPDATE app_registry SET aliases = ?, updated_at = ? WHERE user_id = ? AND package_name = ?',
    JSON.stringify(cleaned),
    now,
    userId,
    packageName
  );

  return getRegisteredApp(db, userId, packageName);
}

export async function listDeepLinkTemplates(
  db: SQLiteDatabase,
  userId: number,
  packageName?: string
): Promise<DeepLinkTemplate[]> {
  const rows = packageName
    ? await db.getAllAsync<DeepLinkRow>(
        'SELECT id, package_name, action, template, enabled FROM app_deep_links WHERE user_id = ? AND package_name = ? ORDER BY action',
        userId,
        packageName
      )
    : await db.getAllAsync<DeepLinkRow>(
        'SELECT id, package_name, action, template, enabled FROM app_deep_links WHERE user_id = ? ORDER BY package_name, action',
        userId
      );

  return rows.flatMap((row) =>
    isAppActionKind(row.action)
      ? [
          {
            id: row.id,
            packageName: row.package_name,
            action: row.action,
            template: row.template,
            enabled: row.enabled === 1,
          },
        ]
      : []
  );
}

export async function upsertDeepLinkTemplate(
  db: SQLiteDatabase,
  userId: number,
  input: { packageName: string; action: AppActionKind; template: string },
  now = Date.now()
): Promise<void> {
  const id = `link_${userId}_${input.packageName}_${input.action}`;
  const template = input.template.trim().slice(0, 2_000);

  if (!template) {
    await db.runAsync(
      'DELETE FROM app_deep_links WHERE user_id = ? AND package_name = ? AND action = ?',
      userId,
      input.packageName,
      input.action
    );
    return;
  }

  await db.runAsync(
    `INSERT INTO app_deep_links
      (id, user_id, package_name, action, template, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(user_id, package_name, action) DO UPDATE SET
       template = excluded.template,
       enabled = 1,
       updated_at = excluded.updated_at`,
    id,
    userId,
    input.packageName,
    input.action,
    template,
    now,
    now
  );
}
