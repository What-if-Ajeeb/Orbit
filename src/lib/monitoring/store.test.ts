import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/lib/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { findingFingerprint, localDayKey } from './rules';
import { getMonitorStore } from './store';
import type { MonitorFinding } from './types';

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

  it('migrates all three monitoring tables and keeps existing user data', async () => {
    const tables = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name IN ('monitor_items', 'monitor_runs', 'brief_log')`
    );

    expect(tables.map((row) => row.name).sort()).toEqual([
      'brief_log',
      'monitor_items',
      'monitor_runs',
    ]);

    await db.execAsync('PRAGMA user_version = 22');
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });

    expect(
      await db.getFirstAsync<{ name: string }>('SELECT name FROM users WHERE id = 1')
    ).toMatchObject({ name: 'Ajeeb' });
    expect(
      await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version')
    ).toMatchObject({ user_version: 23 });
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
      first_seen_at: NOW,
      resolved_at: null,
    });

    await store.syncFindings(1, [], NOW + 2000);
    expect(await store.listOpenItems(1)).toHaveLength(0);
    expect((await store.getItemState(item.fingerprint))?.resolvedAt).toBe(NOW + 2000);

    await store.syncFindings(1, [item], NOW + 3000);
    expect(await store.getItemState(item.fingerprint)).toMatchObject({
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

    await store.markAlerted(item.fingerprint, NOW);
    expect(await store.countAlertsToday(1, NOW)).toBe(1);
    expect((await store.getItemState(item.fingerprint))?.lastAlertedAt).toBe(NOW);

    await store.snooze(item.fingerprint, NOW + 2 * 60 * 60 * 1000, NOW);
    expect((await store.getItemState(item.fingerprint))?.snoozedUntil).toBe(
      NOW + 2 * 60 * 60 * 1000
    );

    await store.dismiss(item.fingerprint, NOW + 1000);
    expect((await store.getItemState(item.fingerprint))?.resolvedAt).toBe(NOW + 1000);

    expect(await store.countAlertsToday(1, new Date(2026, 0, 3, 12).getTime())).toBe(0);
  });

  it('records at most one brief per local day', async () => {
    const store = getMonitorStore(db);
    const localDate = localDayKey(NOW);

    expect(await store.hasBriefForDate(1, localDate)).toBe(false);
    await store.recordBrief({ userId: 1, localDate, messageId: 99 });
    await store.recordBrief({ userId: 1, localDate, messageId: 100 });

    expect(await store.hasBriefForDate(1, localDate)).toBe(true);
    expect(await store.listBriefs(1)).toEqual([
      { userId: 1, localDate, messageId: 99 },
    ]);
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
