import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import {
  DEFAULT_MONITOR_SETTINGS,
  type MonitorSettings,
  type MonitorSource,
} from '@/engine/monitoring/types';

const SETTINGS_KEY = 'orbit.monitoring.settings.v1';
const INTERVALS: ReadonlySet<MonitorSettings['intervalHours']> = new Set([2, 4, 6, 12]);
const SOURCES: readonly MonitorSource[] = ['tasks', 'agent', 'chats', 'calendar', 'gmail'];

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

function clock(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : fallback;
}

function positiveInt(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;
}

/** Unknown or corrupt values fall back to the safe defaults; never throw. */
export function normalizeMonitorSettings(value: unknown): MonitorSettings {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<MonitorSettings>;
  const quiet = raw.quietHours ?? DEFAULT_MONITOR_SETTINGS.quietHours;
  const thresholds = raw.thresholds ?? DEFAULT_MONITOR_SETTINGS.thresholds;
  const sources = { ...DEFAULT_MONITOR_SETTINGS.sources, ...(raw.sources ?? {}) };

  return {
    enabled: raw.enabled === true,
    intervalHours: INTERVALS.has(raw.intervalHours as MonitorSettings['intervalHours'])
      ? (raw.intervalHours as MonitorSettings['intervalHours'])
      : DEFAULT_MONITOR_SETTINGS.intervalHours,
    briefTime: clock(raw.briefTime, DEFAULT_MONITOR_SETTINGS.briefTime),
    quietHours: {
      enabled: quiet.enabled !== false,
      start: clock(quiet.start, DEFAULT_MONITOR_SETTINGS.quietHours.start),
      end: clock(quiet.end, DEFAULT_MONITOR_SETTINGS.quietHours.end),
    },
    dailyAlertCap: positiveInt(raw.dailyAlertCap, DEFAULT_MONITOR_SETTINGS.dailyAlertCap, 1, 20),
    thresholds: {
      approvalHours: positiveInt(
        thresholds.approvalHours,
        DEFAULT_MONITOR_SETTINGS.thresholds.approvalHours,
        1,
        168
      ),
      questionHours: positiveInt(
        thresholds.questionHours,
        DEFAULT_MONITOR_SETTINGS.thresholds.questionHours,
        1,
        168
      ),
    },
    sources: Object.fromEntries(
      SOURCES.map((source) => [source, sources[source] !== false])
    ) as Record<MonitorSource, boolean>,
    aiBrief: raw.aiBrief === true,
    aiChannelDigests: raw.aiChannelDigests === true,
    pausedUntil:
      typeof raw.pausedUntil === 'number' && Number.isFinite(raw.pausedUntil)
        ? raw.pausedUntil
        : null,
  };
}

export async function loadMonitorSettings(): Promise<MonitorSettings> {
  try {
    const raw =
      Platform.OS === 'web'
        ? getWebStorage()?.getItem(SETTINGS_KEY)
        : await SecureStore.getItemAsync(SETTINGS_KEY);

    return raw ? normalizeMonitorSettings(JSON.parse(raw)) : { ...DEFAULT_MONITOR_SETTINGS };
  } catch (error) {
    console.warn('Could not load monitoring settings.', error);
    return { ...DEFAULT_MONITOR_SETTINGS };
  }
}

export async function saveMonitorSettings(
  settings: MonitorSettings
): Promise<MonitorSettings> {
  const normalized = normalizeMonitorSettings(settings);
  const raw = JSON.stringify(normalized);

  if (Platform.OS === 'web') {
    getWebStorage()?.setItem(SETTINGS_KEY, raw);
    return normalized;
  }

  await SecureStore.setItemAsync(SETTINGS_KEY, raw);
  return normalized;
}
