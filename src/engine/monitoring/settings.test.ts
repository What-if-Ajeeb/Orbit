import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadMonitorSettings,
  normalizeMonitorSettings,
  saveMonitorSettings,
} from '@/engine/monitoring/settings';
import { DEFAULT_MONITOR_SETTINGS } from '@/engine/monitoring/types';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
}));

type MemoryStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function memoryStorage(): MemoryStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function webStorage(): MemoryStorage {
  return (globalThis as { localStorage: MemoryStorage }).localStorage;
}

describe('monitoring settings', () => {
  beforeEach(() => {
    (globalThis as { localStorage?: MemoryStorage }).localStorage = memoryStorage();
  });

  it('defaults to monitoring off, AI off, and safe local times', async () => {
    expect(await loadMonitorSettings()).toEqual(DEFAULT_MONITOR_SETTINGS);
    expect(DEFAULT_MONITOR_SETTINGS.enabled).toBe(false);
    expect(DEFAULT_MONITOR_SETTINGS.aiBrief).toBe(false);
    expect(DEFAULT_MONITOR_SETTINGS.intervalHours).toBe(4);
    expect(DEFAULT_MONITOR_SETTINGS.briefTime).toBe('08:00');
    expect(DEFAULT_MONITOR_SETTINGS.quietHours).toEqual({
      enabled: true,
      start: '22:00',
      end: '07:00',
    });
    expect(DEFAULT_MONITOR_SETTINGS.sources.calendar).toBe(false);
    expect(DEFAULT_MONITOR_SETTINGS.sources.gmail).toBe(false);
  });

  it('round-trips opt-in values through the settings JSON key', async () => {
    const settings = {
      ...DEFAULT_MONITOR_SETTINGS,
      enabled: true,
      intervalHours: 6 as const,
      briefTime: '07:30',
      dailyAlertCap: 3,
      thresholds: { approvalHours: 8, questionHours: 36 },
      sources: { tasks: true, agent: false, chats: true, calendar: true, gmail: false },
      aiBrief: true,
      pausedUntil: 1234,
    };

    expect(await saveMonitorSettings(settings)).toEqual(settings);
    expect(await loadMonitorSettings()).toEqual(settings);
    expect(webStorage().getItem('orbit.monitoring.settings.v1')).toContain('"enabled":true');
  });

  it('normalizes corrupt and hostile stored values to safe defaults', async () => {
    expect(normalizeMonitorSettings(null)).toEqual(DEFAULT_MONITOR_SETTINGS);
    expect(
      normalizeMonitorSettings({
        enabled: 'yes',
        intervalHours: 999,
        briefTime: '99:99',
        quietHours: { enabled: false, start: '25:00', end: 'bad' },
        dailyAlertCap: -3,
        thresholds: { approvalHours: 0, questionHours: 10000 },
        sources: { tasks: 'off' },
        aiBrief: 1,
        pausedUntil: 'tomorrow',
      })
    ).toEqual({
      enabled: false,
      intervalHours: 4,
      briefTime: '08:00',
      quietHours: { enabled: false, start: '22:00', end: '07:00' },
      dailyAlertCap: 1,
      thresholds: { approvalHours: 1, questionHours: 168 },
      sources: { tasks: true, agent: true, chats: true, calendar: false, gmail: false },
      aiBrief: false,
      aiChannelDigests: false,
      pausedUntil: null,
    });

    webStorage().setItem('orbit.monitoring.settings.v1', '{not-json');
    expect(await loadMonitorSettings()).toEqual(DEFAULT_MONITOR_SETTINGS);
  });
});
