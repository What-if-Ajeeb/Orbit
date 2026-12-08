import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { loadPulseSnapshot, refreshPulseBrief } from '@/engine/monitoring/pulse-data';
import { getMonitorStore } from '@/engine/monitoring/store';
import {
  DEFAULT_MONITOR_SETTINGS,
  type MonitorFinding,
  type MonitorSettings,
} from '@/engine/monitoring/types';

type TestDb = ReturnType<typeof openTestDatabase>;

const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();

const taskFinding: MonitorFinding = {
  fingerprint: 'tasks:1:overdue',
  source: 'tasks',
  kind: 'overdue',
  itemId: '1',
  title: 'Pay rent',
  occurredAt: NOW - 60_000,
  priority: 100,
};

const calendarFinding: MonitorFinding = {
  fingerprint: 'calendar:evt_1:event',
  source: 'calendar',
  kind: 'event',
  itemId: 'evt_1',
  title: 'Team standup',
  occurredAt: NOW + 60_000,
  priority: 55,
};

const mocks = vi.hoisted(() => ({
  loadSettings: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('@/engine/monitoring/settings', () => ({ loadMonitorSettings: mocks.loadSettings }));
vi.mock('@/engine/monitoring/brief-service', () => ({ refreshMonitorBrief: mocks.refresh }));

function settings(): MonitorSettings {
  return {
    ...DEFAULT_MONITOR_SETTINGS,
    enabled: true,
    sources: { tasks: true, agent: true, chats: true, calendar: false, gmail: false },
  };
}

describe('Pulse read model', () => {
  let db: TestDb;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.loadSettings.mockResolvedValue(settings());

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

  it('hides items from sources the user has switched off but keeps their history', async () => {
    const store = getMonitorStore(db);
    await store.syncFindings(1, [taskFinding, calendarFinding], NOW);
    await store.upsertSourceStatuses(1, [
      { source: 'tasks', state: 'ready', detail: 'Checked.', checkedAt: NOW },
      { source: 'calendar', state: 'ready', detail: 'Checked.', checkedAt: NOW },
    ]);
    await store.saveBrief({
      userId: 1,
      localDate: '2026-01-02',
      generatedAt: NOW,
      trigger: 'manual',
      verifiedText: 'Verified brief',
      aiSummary: 'A suggestion.',
      items: [],
      sourceStatuses: [
        { source: 'tasks', state: 'ready', detail: 'Checked.', checkedAt: NOW },
        { source: 'calendar', state: 'ready', detail: 'Checked.', checkedAt: NOW },
      ],
    });

    const snapshot = await loadPulseSnapshot(db, 1);

    expect(snapshot.openItems.map((item) => item.source)).toEqual(['tasks']);
    expect(snapshot.latestBrief).toMatchObject({
      verifiedText: 'Verified brief',
      aiSummary: 'A suggestion.',
      trigger: 'manual',
    });
    expect(snapshot.briefs).toHaveLength(1);
    expect(snapshot.statuses).toHaveLength(2);
    expect(snapshot.settings.sources.calendar).toBe(false);
  });

  it('delegates manual refresh so alerts and delivery stay out of the UI path', async () => {
    const result = {
      enabled: true,
      paused: false,
      brief: null,
      stored: null,
      statuses: [],
      errors: [],
      findings: 0,
    };
    mocks.refresh.mockResolvedValueOnce(result);

    await expect(refreshPulseBrief(db, 1)).resolves.toBe(result);
    expect(mocks.refresh).toHaveBeenCalledWith({ db, userId: 1 });
  });
});
