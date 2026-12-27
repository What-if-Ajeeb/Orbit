import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Platform } from 'react-native';
import {
  getPreference,
  removePreference,
  setPreference,
} from '@/shared/storage/preferences';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const secureStore = vi.hoisted(() => {
  const values = new Map<string, string>();

  return {
    values,
    getItemAsync: vi.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
    deleteItemAsync: vi.fn(async (key: string) => {
      values.delete(key);
    }),
  };
});

const sqlite = vi.hoisted(() => {
  const values = new Map<string, string>();
  const instances: unknown[] = [];
  const failures = { get: false, set: false, remove: false };
  const calls = { get: 0, set: 0, remove: 0 };

  class FakeSQLiteStorage {
    constructor(readonly databaseName: string) {
      instances.push(this);
    }

    getItemAsync(key: string) {
      calls.get += 1;
      if (failures.get) {
        return Promise.reject(new Error('SQLite read failed'));
      }

      return Promise.resolve(values.get(key) ?? null);
    }

    setItemAsync(key: string, value: string) {
      calls.set += 1;
      if (failures.set) {
        return Promise.reject(new Error('SQLite write failed'));
      }

      values.set(key, value);
      return Promise.resolve();
    }

    removeItemAsync(key: string) {
      calls.remove += 1;
      if (failures.remove) {
        return Promise.reject(new Error('SQLite delete failed'));
      }

      return Promise.resolve(values.delete(key));
    }
  }

  return { values, instances, failures, calls, FakeSQLiteStorage };
});

vi.mock('expo-secure-store', () => secureStore);
vi.mock('expo-sqlite/kv-store', () => ({
  SQLiteStorage: sqlite.FakeSQLiteStorage,
}));

describe('preference storage', () => {
  beforeEach(() => {
    secureStore.values.clear();
    sqlite.values.clear();
    sqlite.failures.get = false;
    sqlite.failures.set = false;
    sqlite.failures.remove = false;
    sqlite.calls.get = 0;
    sqlite.calls.set = 0;
    sqlite.calls.remove = 0;
    vi.clearAllMocks();
  });

  it('migrates a legacy SecureStore value into SQLite once', async () => {
    secureStore.values.set('orbit.theme.v1', 'dark');

    expect(await getPreference('orbit.theme.v1')).toBe('dark');
    expect(sqlite.values.get('orbit.theme.v1')).toBe('dark');
    expect(secureStore.values.has('orbit.theme.v1')).toBe(false);
    expect(secureStore.getItemAsync).toHaveBeenCalledTimes(1);
    expect(secureStore.deleteItemAsync).toHaveBeenCalledWith('orbit.theme.v1');

    vi.clearAllMocks();
    expect(await getPreference('orbit.theme.v1')).toBe('dark');
    expect(secureStore.getItemAsync).not.toHaveBeenCalled();
    expect(secureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it('records a completed legacy check so fresh installs stop reading SecureStore', async () => {
    expect(await getPreference('orbit.onboarding.v1')).toBeNull();
    expect(secureStore.getItemAsync).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    expect(await getPreference('orbit.onboarding.v1')).toBeNull();
    expect(secureStore.getItemAsync).not.toHaveBeenCalled();
  });

  it('writes and removes preferences through SQLite', async () => {
    await setPreference('orbit.tablet-layout.v1', '{"contextPanelRatio":0.3}');
    expect(sqlite.values.get('orbit.tablet-layout.v1')).toBe(
      '{"contextPanelRatio":0.3}'
    );
    expect(secureStore.setItemAsync).not.toHaveBeenCalled();

    secureStore.values.set('orbit.tablet-layout.v1', 'legacy');

    await removePreference('orbit.tablet-layout.v1');
    expect(sqlite.values.has('orbit.tablet-layout.v1')).toBe(false);
    expect(secureStore.values.has('orbit.tablet-layout.v1')).toBe(false);
  });

  it('prefers the SQLite copy over a stale SecureStore value', async () => {
    sqlite.values.set('orbit.bottom-navigation.v2', 'new');
    secureStore.values.set('orbit.bottom-navigation.v2', 'old');

    expect(await getPreference('orbit.bottom-navigation.v2')).toBe('new');
    expect(secureStore.getItemAsync).not.toHaveBeenCalled();
  });

  it('retries migration when the SQLite write fails and keeps the legacy copy', async () => {
    secureStore.values.set('orbit.theme.v1', 'dark');
    sqlite.failures.set = true;

    expect(await getPreference('orbit.theme.v1')).toBe('dark');
    expect(secureStore.values.get('orbit.theme.v1')).toBe('dark');
    expect(sqlite.values.has('orbit.theme.v1')).toBe(false);

    sqlite.failures.set = false;
    vi.clearAllMocks();

    expect(await getPreference('orbit.theme.v1')).toBe('dark');
    expect(sqlite.values.get('orbit.theme.v1')).toBe('dark');
    expect(secureStore.values.has('orbit.theme.v1')).toBe(false);
    expect(secureStore.getItemAsync).toHaveBeenCalledTimes(1);
  });

  it('falls back to SecureStore when SQLite reads and writes fail', async () => {
    secureStore.values.set('orbit.tablet-layout.v1', 'legacy');
    sqlite.failures.get = true;

    expect(await getPreference('orbit.tablet-layout.v1')).toBe('legacy');

    sqlite.failures.get = false;
    sqlite.failures.set = true;

    await setPreference('orbit.theme.v1', 'light');
    expect(secureStore.values.get('orbit.theme.v1')).toBe('light');

    await removePreference('orbit.theme.v1');
    expect(secureStore.values.has('orbit.theme.v1')).toBe(false);
  });

  it('keeps a SecureStore fallback value visible after SQLite recovers', async () => {
    const marker = 'orbit.storage.legacy-checked.v1:orbit.theme.v1';

    expect(await getPreference('orbit.theme.v1')).toBeNull();
    expect(sqlite.values.get(marker)).toBe('1');

    sqlite.failures.set = true;
    await setPreference('orbit.theme.v1', 'light');

    expect(secureStore.values.get('orbit.theme.v1')).toBe('light');
    expect(sqlite.values.has(marker)).toBe(false);

    sqlite.failures.set = false;
    expect(await getPreference('orbit.theme.v1')).toBe('light');
    expect(sqlite.values.get('orbit.theme.v1')).toBe('light');
    expect(secureStore.values.has('orbit.theme.v1')).toBe(false);
  });

  it('uses localStorage on web without touching SQLite or SecureStore', async () => {
    const web = new Map<string, string>();
    const originalOs = Platform.OS;
    (Platform as { OS: string }).OS = 'web';
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => web.get(key) ?? null,
      setItem: (key: string, value: string) => {
        web.set(key, value);
      },
      removeItem: (key: string) => {
        web.delete(key);
      },
    });

    try {
      await setPreference('orbit.theme.v1', 'dark');
      expect(web.get('orbit.theme.v1')).toBe('dark');
      expect(await getPreference('orbit.theme.v1')).toBe('dark');
      expect(sqlite.calls).toEqual({ get: 0, set: 0, remove: 0 });
      expect(secureStore.getItemAsync).not.toHaveBeenCalled();
      expect(secureStore.setItemAsync).not.toHaveBeenCalled();

      await removePreference('orbit.theme.v1');
      expect(web.has('orbit.theme.v1')).toBe(false);
    } finally {
      (Platform as { OS: string }).OS = originalOs;
      vi.unstubAllGlobals();
    }
  });
});
