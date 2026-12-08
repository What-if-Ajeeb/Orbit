import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { refreshMonitorBrief } from '@/engine/monitoring/brief-service';
import { getMonitorStore } from '@/engine/monitoring/store';
import {
  DEFAULT_MONITOR_SETTINGS,
  type MonitorFinding,
  type MonitorSettings,
} from '@/engine/monitoring/types';

type TestDb = ReturnType<typeof openTestDatabase>;

const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();

const finding: MonitorFinding = {
  fingerprint: 'tasks:1:overdue',
  source: 'tasks',
  kind: 'overdue',
  itemId: '1',
  title: 'Pay rent',
  occurredAt: NOW - 3 * 60 * 60 * 1000,
  deepLink: '/task/1',
  priority: 100,
};

const mocks = vi.hoisted(() => ({
  loadSettings: vi.fn(),
  scan: vi.fn(),
  summary: vi.fn(),
}));

vi.mock('@/engine/monitoring/settings', () => ({ loadMonitorSettings: mocks.loadSettings }));
vi.mock('@/engine/monitoring/sources', () => ({ scanMonitorSources: mocks.scan }));
vi.mock('@/engine/monitoring/ai-brief', () => ({ buildBriefSummary: mocks.summary }));

function enabledSettings(): MonitorSettings {
  return { ...DEFAULT_MONITOR_SETTINGS, enabled: true };
}

describe('monitoring brief service', () => {
  let db: TestDb;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.loadSettings.mockResolvedValue(enabledSettings());
    mocks.scan.mockResolvedValue({
      findings: [finding],
      scannedSources: ['tasks'],
      statuses: [
        {
          source: 'tasks',
          state: 'ready',
          detail: 'Checked 1 local item.',
          checkedAt: NOW,
        },
      ],
      errors: [],
    });
    mocks.summary.mockResolvedValue({ text: '', usedAi: false });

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

  it('does not scan or store anything when monitoring is off', async () => {
    mocks.loadSettings.mockResolvedValueOnce({ ...DEFAULT_MONITOR_SETTINGS, enabled: false });

    const result = await refreshMonitorBrief({ db, userId: 1, now: NOW });

    expect(result).toMatchObject({ enabled: false, brief: null, stored: null, findings: 0 });
    expect(mocks.scan).not.toHaveBeenCalled();
    expect(await getMonitorStore(db).listBriefs(1)).toEqual([]);
  });

  it('does not scan while monitoring is paused', async () => {
    mocks.loadSettings.mockResolvedValueOnce({
      ...enabledSettings(),
      pausedUntil: NOW + 24 * 60 * 60 * 1000,
    });

    const result = await refreshMonitorBrief({ db, userId: 1, now: NOW });

    expect(result).toMatchObject({ enabled: true, paused: true, findings: 0 });
    expect(mocks.scan).not.toHaveBeenCalled();
    expect(await getMonitorStore(db).listBriefs(1)).toEqual([]);
  });

  it('stores a verified manual brief separately from the AI note', async () => {
    mocks.summary.mockResolvedValueOnce({ text: 'Focus on rent first.', usedAi: true });

    const result = await refreshMonitorBrief({ db, userId: 1, now: NOW });

    expect(result.enabled).toBe(true);
    expect(result.stored).toMatchObject({
      userId: 1,
      trigger: 'manual',
      aiSummary: 'Focus on rent first.',
      messageId: null,
    });
    expect(result.stored?.verifiedText).toContain('- Task: Pay rent');
    expect(result.stored?.verifiedText).not.toContain('Focus on rent first.');
    expect(result.stored?.items).toHaveLength(1);
    expect(result.stored?.sourceStatuses[0]).toMatchObject({
      source: 'tasks',
      state: 'ready',
    });

    const store = getMonitorStore(db);
    expect(await store.listBriefs(1)).toHaveLength(1);
    expect(await store.listSourceStatuses(1)).toEqual([
      {
        source: 'tasks',
        state: 'ready',
        detail: 'Checked 1 local item.',
        checkedAt: NOW,
      },
    ]);
  });

  it('updates today’s brief in place instead of duplicating history', async () => {
    await refreshMonitorBrief({ db, userId: 1, now: NOW });
    mocks.scan.mockResolvedValueOnce({
      findings: [],
      scannedSources: ['tasks'],
      statuses: [
        { source: 'tasks', state: 'ready', detail: 'Checked; nothing needs attention.', checkedAt: NOW },
      ],
      errors: [],
    });

    const second = await refreshMonitorBrief({ db, userId: 1, now: NOW + 60_000 });

    expect(second.stored?.items).toEqual([]);
    expect(second.stored?.verifiedText).toContain('Nothing needs your attention this morning.');
    expect(await getMonitorStore(db).listBriefs(1)).toHaveLength(1);
  });

  it('keeps honest source warnings in the stored brief', async () => {
    mocks.scan.mockResolvedValueOnce({
      findings: [finding],
      scannedSources: ['tasks'],
      statuses: [
        { source: 'tasks', state: 'ready', detail: 'Checked 1 local item.', checkedAt: NOW },
        {
          source: 'gmail',
          state: 'disconnected',
          detail: 'Connect Gmail in Connections to monitor it.',
          checkedAt: NOW,
        },
      ],
      errors: ['gmail: disconnected'],
    });

    const result = await refreshMonitorBrief({ db, userId: 1, now: NOW });

    expect(result.errors).toEqual(['gmail: disconnected']);
    expect(result.stored?.sourceStatuses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'gmail', state: 'disconnected' }),
      ])
    );
  });
});
