import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import type { MonitorPowerState } from '@/engine/monitoring/battery';
import { DEFAULT_MONITOR_SETTINGS, type MonitorFinding, type MonitorSettings } from '@/engine/monitoring/types';
import { runMonitoringWork } from '@/engine/monitoring/worker';

type TestDb = ReturnType<typeof openTestDatabase>;
const NOW = new Date(2026, 0, 2, 8, 0, 0).getTime();

const finding: MonitorFinding = {
  fingerprint: 'tasks:1:overdue',
  source: 'tasks',
  kind: 'overdue',
  itemId: '1',
  title: 'Pay rent',
  occurredAt: NOW - 3 * 60 * 60 * 1000,
  deepLink: '/task/1',
};

const mocks = vi.hoisted(() => ({
  power: null as { batteryLevel: number; batteryState: number; lowPowerMode: boolean } | null,
  loadSettings: vi.fn(async (): Promise<MonitorSettings> => ({
    enabled: false,
    intervalHours: 4,
    briefTime: '08:00',
    quietHours: { enabled: true, start: '22:00', end: '07:00' },
    dailyAlertCap: 5,
    thresholds: { approvalHours: 6, questionHours: 24 },
    sources: { tasks: true, agent: true, chats: true, calendar: false, gmail: false },
    aiBrief: false,
    aiChannelDigests: false,
    pausedUntil: null,
  })),
  readPower: vi.fn(async (): Promise<MonitorPowerState | null> => null),
  scan: vi.fn(async () => ({
    findings: [] as MonitorFinding[],
    scannedSources: [] as string[],
    statuses: [] as {
      source: MonitorFinding['source'];
      state: 'ready';
      detail: string | null;
      checkedAt: number;
    }[],
    errors: [] as string[],
  })),
  deliver: vi.fn(async () => ({ id: 77 })),
  scheduleNotification: vi.fn(async () => true),
  requestPermission: vi.fn(async () => true),
  cancelNotification: vi.fn(async () => undefined),
  presentAlert: vi.fn(async () => true),
  summary: vi.fn(async () => ({ text: '', usedAi: false })),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-sqlite', () => ({ openDatabaseAsync: vi.fn() }));
vi.mock('@/engine/monitoring/settings', () => ({ loadMonitorSettings: mocks.loadSettings }));
vi.mock('@/engine/monitoring/battery', () => ({
  readMonitorPowerState: mocks.readPower,
  shouldSkipForBattery: (power: {
    batteryLevel: number;
    batteryState: number;
    lowPowerMode: boolean;
  }) => power.lowPowerMode || (power.batteryState === 1 && power.batteryLevel <= 0.15),
}));
vi.mock('@/engine/monitoring/notifications', () => ({
  cancelDailyBriefNotification: mocks.cancelNotification,
  isBriefDueAt: (now: number, briefTime: string) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(briefTime);
    if (!match) return false;
    const date = new Date(now);
    return date.getHours() * 60 + date.getMinutes() >= Number(match[1]) * 60 + Number(match[2]);
  },
  presentMonitorAlert: mocks.presentAlert,
  requestMonitorNotificationPermission: mocks.requestPermission,
  scheduleDailyBriefNotification: mocks.scheduleNotification,
}));
vi.mock('@/engine/monitoring/sources', () => ({ scanMonitorSources: mocks.scan }));
vi.mock('@/engine/monitoring/delivery', () => ({ deliverMonitorMessage: mocks.deliver }));
vi.mock('@/engine/monitoring/ai-brief', () => ({ buildBriefSummary: mocks.summary }));

describe('monitoring worker', () => {
  let db: TestDb;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.loadSettings.mockImplementation(async () => ({ ...DEFAULT_MONITOR_SETTINGS }));
    mocks.readPower.mockImplementation(async () => mocks.power);
    mocks.scan.mockImplementation(async () => ({
      findings: [finding],
      scannedSources: ['tasks'],
      statuses: [
        { source: 'tasks', state: 'ready', detail: 'Checked 1 local item.', checkedAt: NOW },
      ],
      errors: [],
    }));
    mocks.deliver.mockImplementation(async () => ({ id: 78 + mocks.deliver.mock.calls.length }));
    mocks.summary.mockImplementation(async () => ({ text: '', usedAi: false }));
    mocks.power = null;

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

  it('does nothing while monitoring is off', async () => {
    mocks.loadSettings.mockResolvedValueOnce({ ...DEFAULT_MONITOR_SETTINGS, enabled: false });

    const result = await runMonitoringWork({ db, now: NOW, foreground: true });

    expect(result).toMatchObject({ ran: false, skipReason: 'disabled' });
    expect(mocks.scan).not.toHaveBeenCalled();
    expect(mocks.cancelNotification).toHaveBeenCalled();
  });

  it('scans, alerts, records the run and delivers one brief at 08:00', async () => {
    mocks.loadSettings.mockResolvedValueOnce({ ...DEFAULT_MONITOR_SETTINGS, enabled: true });

    const result = await runMonitoringWork({ db, now: NOW, foreground: true });

    expect(result).toMatchObject({
      ran: true,
      alerts: 1,
      briefGenerated: true,
      briefDelivered: true,
      findings: 1,
      scannedSources: ['tasks'],
      error: null,
    });
    expect(mocks.deliver).toHaveBeenCalledTimes(2);
    expect(mocks.presentAlert).toHaveBeenCalledTimes(1);
    expect(mocks.scheduleNotification).toHaveBeenCalledWith('08:00', expect.objectContaining({ enabled: true }));
    expect(await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM monitor_runs')).toEqual({
      count: 1,
    });
    expect(await db.getFirstAsync<{ message_id: number }>('SELECT message_id FROM brief_log')).toEqual({
      message_id: expect.any(Number),
    });
    expect(
      await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM monitor_briefs')
    ).toEqual({ count: 1 });
    expect(
      await db.getFirstAsync<{ last_alerted_at: number | null }>(
        'SELECT last_alerted_at FROM monitor_items WHERE fingerprint = ?',
        finding.fingerprint
      )
    ).toEqual({ last_alerted_at: NOW });
  });

  it('skips remote work on low battery but still forms a quiet-hours brief', async () => {
    mocks.loadSettings.mockResolvedValueOnce({ ...DEFAULT_MONITOR_SETTINGS, enabled: true });
    mocks.power = { batteryLevel: 0.1, batteryState: 1, lowPowerMode: false };
    const batteryResult = await runMonitoringWork({ db, now: NOW });
    expect(batteryResult.skipReason).toBe('battery');
    expect(mocks.scan).not.toHaveBeenCalled();

    mocks.power = null;
    mocks.loadSettings.mockResolvedValue({
      ...DEFAULT_MONITOR_SETTINGS,
      enabled: true,
      quietHours: { enabled: true, start: '07:00', end: '09:00' },
    });
    const quietResult = await runMonitoringWork({ db, now: NOW });

    expect(quietResult).toMatchObject({
      ran: true,
      briefGenerated: true,
      briefDelivered: false,
      alerts: 0,
    });
    expect(mocks.scan).toHaveBeenCalledTimes(1);
    expect(mocks.deliver).not.toHaveBeenCalled();

    // The stored brief is delivered by the first run after quiet hours.
    const later = await runMonitoringWork({ db, now: NOW + 61 * 60 * 1000 });
    expect(later.briefDelivered).toBe(true);
    expect(mocks.deliver).toHaveBeenCalledTimes(1);
  });

  it('does not rescan or rewrite the brief inside the same interval', async () => {
    mocks.loadSettings.mockImplementation(async () => ({ ...DEFAULT_MONITOR_SETTINGS, enabled: true }));
    await runMonitoringWork({ db, now: NOW });

    const second = await runMonitoringWork({ db, now: NOW + 60 * 60 * 1000 });

    expect(second.skipReason).toBe('too-soon');
    expect(mocks.scan).toHaveBeenCalledTimes(1);
    expect(await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM brief_log')).toEqual({
      count: 1,
    });
  });

  it('honors an explicit forced scan inside the interval', async () => {
    mocks.loadSettings.mockImplementation(async () => ({ ...DEFAULT_MONITOR_SETTINGS, enabled: true }));
    await runMonitoringWork({ db, now: NOW });

    const forced = await runMonitoringWork({
      db,
      now: NOW + 60 * 60 * 1000,
      foreground: true,
      force: true,
    });

    expect(forced.ran).toBe(true);
    expect(mocks.scan).toHaveBeenCalledTimes(2);
  });

  it('keeps the verified brief and labels the AI note separately', async () => {
    mocks.summary.mockResolvedValueOnce({ text: 'Just one thing today.', usedAi: true });
    mocks.loadSettings.mockResolvedValueOnce({
      ...DEFAULT_MONITOR_SETTINGS,
      enabled: true,
      aiBrief: true,
    });

    await runMonitoringWork({ db, now: NOW });

    expect(mocks.summary).toHaveBeenCalled();
    expect(mocks.deliver).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('- Task: Pay rent'),
        aiGenerated: true,
      })
    );
    expect(mocks.deliver).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining('AI note (not verified)\nJust one thing today.'),
      })
    );
  });
});
