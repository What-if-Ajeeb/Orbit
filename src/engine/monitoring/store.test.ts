import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { findingFingerprint, localDayKey } from '@/engine/monitoring/rules';
import { getMonitorStore } from '@/engine/monitoring/store';
import type { MonitorFinding } from '@/engine/monitoring/types';

type TestDb = ReturnType<typeof openTestDatabase>;

const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();

function finding(overrides: Partial<MonitorFinding> = {}): MonitorFinding {
  return {
    fingerprint: findingFingerprint('tasks', '1', 'due'),
    source: 'tasks',
    kind: 'due',
    itemId: '1',
    title: 'Pay bill',
    occurredAt: NOW,
    ...overrides,
  };
}

describe('monitoring store', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      NOW
    );
  });

  afterEach(() => {
    db.close();
  });

  it('migrates all monitoring tables and keeps existing user data', async () => {
    const tables = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name IN ('monitor_items', 'monitor_runs', 'brief_log',
                    'monitor_source_status', 'monitor_briefs')`
    );

    expect(tables.map((row) => row.name).sort()).toEqual([
      'brief_log',
      'monitor_briefs',
      'monitor_items',
      'monitor_runs',
      'monitor_source_status',
    ]);

    await db.execAsync('PRAGMA user_version = 23');
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });

    expect(
      await db.getFirstAsync<{ name: string }>('SELECT name FROM users WHERE id = 1')
    ).toMatchObject({ name: 'Ajeeb' });
    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')
    ).toMatchObject({ user_version: 30 });
  });

  it('upgrades the legacy monitor table without losing existing findings', async () => {
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (2, 'Second', 'second@example.com', 'hash', 'salt', ?)`,
      NOW
    );

    await db.execAsync(`
      DROP TABLE monitor_items;
      CREATE TABLE monitor_items (
        fingerprint TEXT PRIMARY KEY NOT NULL,
        user_id INTEGER NOT NULL,
        source TEXT NOT NULL,
        kind TEXT NOT NULL,
        first_seen_at INTEGER NOT NULL,
        last_alerted_at INTEGER,
        snoozed_until INTEGER,
        resolved_at INTEGER,
        FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
      );
      INSERT INTO monitor_items
        (fingerprint, user_id, source, kind, first_seen_at, last_alerted_at,
         snoozed_until, resolved_at)
      VALUES ('tasks:1:due', 1, 'tasks', 'due', ${NOW}, ${NOW}, NULL, NULL);
      PRAGMA user_version = 23;
    `);

    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });

    expect(
      await db.getFirstAsync<{
        fingerprint: string;
        title: string | null;
        first_seen_at: number;
        occurred_at: number;
        last_alerted_at: number | null;
      }>(
        `SELECT fingerprint, title, first_seen_at, occurred_at, last_alerted_at
         FROM monitor_items WHERE user_id = 1`
      )
    ).toEqual({
      fingerprint: 'tasks:1:due',
      title: null,
      first_seen_at: NOW,
      occurred_at: NOW,
      last_alerted_at: NOW,
    });

    // The primary key is per user, so both local users can keep the same finding.
    await db.runAsync(
      `INSERT INTO monitor_items
         (fingerprint, user_id, source, kind, first_seen_at, last_seen_at, priority)
       VALUES ('tasks:1:due', 2, 'tasks', 'due', ?, ?, 0)`,
      NOW,
      NOW
    );
    expect(
      await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM monitor_items WHERE fingerprint = 'tasks:1:due'`
      )
    ).toEqual({ count: 2 });
  });

  it('deduplicates findings, resolves missing ones, and reopens resolved ones', async () => {
    const store = getMonitorStore(db);
    const item = finding();

    await store.syncFindings(1, [item], NOW);
    await store.syncFindings(1, [item], NOW + 1000);

    const open = await store.listOpenItems(1);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      fingerprint: item.fingerprint,
      source: 'tasks',
      kind: 'due',
      firstSeenAt: NOW,
      resolvedAt: null,
    });

    await store.syncFindings(1, [], NOW + 2000);
    expect(await store.listOpenItems(1)).toHaveLength(0);
    expect((await store.getItemState(1, item.fingerprint))?.resolvedAt).toBe(NOW + 2000);

    await store.syncFindings(1, [item], NOW + 3000);
    expect(await store.getItemState(1, item.fingerprint)).toMatchObject({
      firstSeenAt: NOW + 3000,
      lastAlertedAt: null,
      resolvedAt: null,
    });
  });

  it('keeps only the last 50 scan runs and records errors', async () => {
    const store = getMonitorStore(db);

    for (let index = 0; index < 55; index += 1) {
      await store.recordScan({
        userId: 1,
        startedAt: NOW + index,
        finishedAt: NOW + index + 1,
        sources: ['tasks'],
        foundCount: index,
        error: index === 54 ? 'source failed' : null,
      });
    }

    const runs = await store.listRuns(1, 100);
    expect(runs).toHaveLength(50);
    expect(runs[0]).toMatchObject({
      foundCount: 54,
      error: 'source failed',
      sourcesJson: '["tasks"]',
      userId: 1,
    });
  });

  it('tracks alerts, snooze, dismiss and the daily cap counter', async () => {
    const store = getMonitorStore(db);
    const item = finding();
    await store.syncFindings(1, [item], NOW);

    await store.markAlerted(1, item.fingerprint, NOW);
    expect(await store.countAlertsToday(1, NOW)).toBe(1);
    expect((await store.getItemState(1, item.fingerprint))?.lastAlertedAt).toBe(NOW);

    await store.snooze(1, item.fingerprint, NOW + 2 * 60 * 60 * 1000, NOW);
    expect((await store.getItemState(1, item.fingerprint))?.snoozedUntil).toBe(
      NOW + 2 * 60 * 60 * 1000
    );

    await store.dismiss(1, item.fingerprint, NOW + 1000);
    expect((await store.getItemState(1, item.fingerprint))?.resolvedAt).toBe(NOW + 1000);

    expect(await store.countAlertsToday(1, new Date(2026, 0, 3, 12).getTime())).toBe(0);
  });

  it('stores one brief per local day and keeps the delivery log', async () => {
    const store = getMonitorStore(db);
    const localDate = localDayKey(NOW);
    const base = {
      userId: 1,
      localDate,
      generatedAt: NOW,
      verifiedText: 'Verified brief',
      aiSummary: null,
      items: [],
      sourceStatuses: [],
    };

    expect(await store.hasBriefForDate(1, localDate)).toBe(false);
    await store.saveBrief({ ...base, trigger: 'scheduled' });
    await store.saveBrief({
      ...base,
      generatedAt: NOW + 1000,
      trigger: 'manual',
      verifiedText: 'Refreshed brief',
    });

    expect(await store.hasBriefForDate(1, localDate)).toBe(true);
    const briefs = await store.listBriefs(1);
    expect(briefs).toHaveLength(1);
    expect(briefs[0]).toMatchObject({
      localDate,
      trigger: 'manual',
      verifiedText: 'Refreshed brief',
      messageId: null,
    });

    await store.markBriefDelivered({ userId: 1, localDate, messageId: 99 });
    expect(await store.listBriefLog(1)).toEqual([{ userId: 1, localDate, messageId: 99 }]);
    expect((await store.listBriefs(1))[0]?.messageId).toBe(99);
  });

  it('keeps identical fingerprints separate for different local users', async () => {
    const store = getMonitorStore(db);
    const item = finding();

    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (2, 'Second', 'second@example.com', 'hash', 'salt', ?)`,
      NOW
    );
    await store.syncFindings(1, [item], NOW);
    await store.syncFindings(2, [item], NOW);

    expect(await store.listOpenItems(1)).toHaveLength(1);
    expect(await store.listOpenItems(2)).toHaveLength(1);
    await store.dismiss(1, item.fingerprint, NOW + 1);
    expect(await store.listOpenItems(1)).toHaveLength(0);
    expect(await store.listOpenItems(2)).toHaveLength(1);
  });

  it('exposes muted channel ids for the alert policy', async () => {
    await db.runAsync(
      `INSERT INTO channels (id, user_id, name, muted, created_at)
       VALUES ('ch_muted', 1, 'Morning brief', 1, ?),
              ('ch_open', 1, 'Work', 0, ?)`,
      NOW,
      NOW
    );

    expect(await getMonitorStore(db).listMutedChannelIds(1)).toEqual(new Set(['ch_muted']));
  });
});
