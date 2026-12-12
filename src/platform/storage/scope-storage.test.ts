import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SCOPE_STORAGE_KEY,
  clearScopePreference,
  readScopePreference,
  writeScopePreference,
} from '@/platform/storage/scope-storage';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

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

vi.mock('expo-secure-store', () => secureStore);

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

function setWebStorage(storage: MemoryStorage): void {
  (globalThis as { localStorage?: MemoryStorage }).localStorage = storage;
}

describe('scope storage', () => {
  beforeEach(() => {
    setWebStorage(memoryStorage());
    secureStore.values.clear();
    vi.clearAllMocks();
  });

  it('persists, reads and clears the last scope under one key', async () => {
    expect(await readScopePreference()).toBeNull();

    await writeScopePreference('{"kind":"set","setId":"cs_1"}');

    expect(await readScopePreference()).toBe('{"kind":"set","setId":"cs_1"}');
    expect(
      (globalThis as { localStorage?: MemoryStorage }).localStorage?.getItem(
        SCOPE_STORAGE_KEY
      )
    ).toBe('{"kind":"set","setId":"cs_1"}');

    await clearScopePreference();

    expect(await readScopePreference()).toBeNull();
  });

  it('fails closed when storage is unavailable', async () => {
    setWebStorage({
      getItem: () => {
        throw new Error('storage disabled');
      },
      setItem: () => {
        throw new Error('storage disabled');
      },
      removeItem: () => {
        throw new Error('storage disabled');
      },
    });

    expect(await readScopePreference()).toBeNull();
    await expect(writeScopePreference('x')).resolves.toBeUndefined();
    await expect(clearScopePreference()).resolves.toBeUndefined();
  });
});
