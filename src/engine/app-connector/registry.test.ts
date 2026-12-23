import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  getRegisteredApp,
  getRegistryLastSync,
  listDeepLinkTemplates,
  listRegisteredApps,
  setActionGrant,
  setAppAliases,
  setAppEnabled,
  syncInstalledApps,
  upsertDeepLinkTemplate,
} from '@/engine/app-connector/registry';
import { listRecentAppAudit, recordAppAudit } from '@/engine/app-connector/audit';
import type { InstalledApp } from '@/engine/app-connector/types';
import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

function installed(overrides: Partial<InstalledApp> = {}): InstalledApp {
  return {
    packageName: 'com.example.chat',
    appName: 'Example Chat',
    category: 'messaging',
    actions: ['send_message', 'launch'],
    iconUri: 'file:///icon.png',
    systemApp: false,
    ...overrides,
  };
}

let db: TestDatabase;

beforeEach(async () => {
  db = createTestDatabase();
  await db.execAsync(`
    INSERT INTO users (id, name) VALUES (1, 'Test user');

    CREATE TABLE app_registry (
      user_id INTEGER NOT NULL,
      package_name TEXT NOT NULL,
      app_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'app',
      supported_actions TEXT NOT NULL DEFAULT '[]',
      granted_actions TEXT NOT NULL DEFAULT '[]',
      aliases TEXT NOT NULL DEFAULT '[]',
      icon_uri TEXT,
      enabled INTEGER NOT NULL DEFAULT 0,
      available INTEGER NOT NULL DEFAULT 1,
      system_app INTEGER NOT NULL DEFAULT 0,
      last_seen_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, package_name)
    );
    CREATE TABLE app_deep_links (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      package_name TEXT NOT NULL,
      action TEXT NOT NULL,
      template TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE (user_id, package_name, action)
    );
    CREATE TABLE app_action_audit (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      conversation_id INTEGER,
      agent_id TEXT,
      action_id TEXT,
      package_name TEXT,
      app_name TEXT,
      action TEXT NOT NULL,
      recipient TEXT,
      status TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      intent_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE permission_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
});

afterEach(() => {
  db.close();
});

describe('app registry', () => {
  it('starts discovered apps disabled and grants only harmless actions on enable', async () => {
    await syncInstalledApps(db, 1, [
      installed({
        actions: ['send_message', 'open_url', 'launch'],
      }),
    ], 100);

    const fresh = await getRegisteredApp(db, 1, 'com.example.chat');
    expect(fresh).toMatchObject({ enabled: false, grantedActions: [], available: true });
    expect(fresh?.actions).toEqual(['send_message', 'open_url', 'launch']);

    const enabled = await setAppEnabled(db, 1, 'com.example.chat', true, 200);
    expect(enabled?.enabled).toBe(true);
    expect(enabled?.grantedActions).toEqual(['open_url', 'launch']);

    const granted = await setActionGrant(db, 1, 'com.example.chat', 'send_message', true, 300);
    expect(granted?.grantedActions).toContain('send_message');

    const revoked = await setActionGrant(db, 1, 'com.example.chat', 'launch', false, 400);
    expect(revoked?.grantedActions).toContain('launch');
  });

  it('preserves aliases and grants across a sync and intersects removed capabilities', async () => {
    await syncInstalledApps(db, 1, [installed()], 100);
    await setAppEnabled(db, 1, 'com.example.chat', true, 110);
    await setActionGrant(db, 1, 'com.example.chat', 'send_message', true, 120);
    await setAppAliases(db, 1, 'com.example.chat', ['chat', '  chat  ', 'aabb'], 130);

    const after = await syncInstalledApps(db, 1, [installed()], 200);
    expect(after[0].enabled).toBe(true);
    expect(after[0].aliases).toEqual(['chat', 'aabb']);
    expect(after[0].grantedActions).toContain('send_message');

    const narrowed = await syncInstalledApps(
      db,
      1,
      [installed({ actions: ['launch'] })],
      300
    );
    expect(narrowed[0].grantedActions).toEqual(['launch']);
  });

  it('marks uninstalled apps unavailable without deleting their settings', async () => {
    await syncInstalledApps(db, 1, [installed(), installed({
      packageName: 'com.example.notes',
      appName: 'Notes',
    })], 100);
    await setAppAliases(db, 1, 'com.example.notes', ['aabb'], 110);

    const after = await syncInstalledApps(db, 1, [installed()], 200);
    const notes = after.find((app) => app.packageName === 'com.example.notes');

    expect(notes?.available).toBe(false);
    expect(notes?.aliases).toEqual(['aabb']);
    expect(await getRegistryLastSync(db, 1)).toBe(200);
  });

  it('stores and lists app-specific deep-link templates', async () => {
    await upsertDeepLinkTemplate(db, 1, {
      packageName: 'com.example.chat',
      action: 'send_message',
      template: 'examplechat://send?text={body}',
    }, 100);

    const templates = await listDeepLinkTemplates(db, 1, 'com.example.chat');
    expect(templates).toHaveLength(1);
    expect(templates[0]).toMatchObject({
      packageName: 'com.example.chat',
      action: 'send_message',
      template: 'examplechat://send?text={body}',
      enabled: true,
    });

    await upsertDeepLinkTemplate(db, 1, {
      packageName: 'com.example.chat',
      action: 'send_message',
      template: '',
    }, 200);
    expect(await listDeepLinkTemplates(db, 1)).toEqual([]);
  });

  it('orders connected apps before disconnected ones', async () => {
    await syncInstalledApps(db, 1, [
      installed({ packageName: 'com.a', appName: 'Alpha' }),
      installed({ packageName: 'com.z', appName: 'Zeta' }),
    ], 100);
    await setAppEnabled(db, 1, 'com.z', true, 110);

    const apps = await listRegisteredApps(db, 1);
    expect(apps.map((app) => app.packageName)).toEqual(['com.z', 'com.a']);
  });
});

describe('app audit', () => {
  it('records attempts and reads them newest first', async () => {
    await recordAppAudit(db, {
      userId: 1,
      action: 'send_message',
      packageName: 'com.example.chat',
      appName: 'Example Chat',
      status: 'proposed',
      detail: 'Prepared.',
      now: 100,
    });
    await recordAppAudit(db, {
      userId: 1,
      action: 'launch',
      packageName: 'com.example.notes',
      status: 'executed',
      now: 200,
    });

    const entries = await listRecentAppAudit(db, 1);
    expect(entries).toHaveLength(2);
    expect(entries[0].action).toBe('launch');
    expect(entries[1].status).toBe('proposed');
  });
});
