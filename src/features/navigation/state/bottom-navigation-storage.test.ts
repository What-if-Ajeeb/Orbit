import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BOTTOM_NAV_STORAGE_KEY_V1,
  BOTTOM_NAV_STORAGE_KEY_V2,
  clearBottomNavIds,
  defaultBottomNavConfig,
  loadBottomNavConfig,
  loadBottomNavIds,
  normalizeStoredNavIds,
  saveBottomNavConfig,
  saveBottomNavIds,
} from '@/features/navigation/state/bottom-navigation-storage';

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

function webStorage(): MemoryStorage {
  return (globalThis as { localStorage?: MemoryStorage }).localStorage as MemoryStorage;
}

describe('bottom navigation storage', () => {
  beforeEach(() => {
    setWebStorage(memoryStorage());
    secureStore.values.clear();
    vi.clearAllMocks();
  });

  it('normalizes malformed stored values to exactly three unique IDs', () => {
    expect(
      normalizeStoredNavIds(['chat', 'chat', '', 'tasks', 42, 'plugin:a:b'])
    ).toEqual(['chat', 'tasks', 'plugin:a:b']);
    expect(normalizeStoredNavIds(null)).toEqual(['chat', 'tasks', 'make']);
  });

  it('persists, loads, and restores defaults', async () => {
    const saved = await saveBottomNavIds(['buddy', 'chat', 'buddy', 'projects']);

    expect(saved).toEqual(['buddy', 'chat', 'projects']);
    expect(await loadBottomNavIds()).toEqual(saved);

    await clearBottomNavIds();
    expect(await loadBottomNavIds()).toEqual(['chat', 'tasks', 'make']);
  });

  it('migrates v1 to v2 without losing saved slots', async () => {
    webStorage().setItem(
      BOTTOM_NAV_STORAGE_KEY_V1,
      JSON.stringify(['buddy', 'chat', 'projects'])
    );

    expect(await loadBottomNavIds()).toEqual(['buddy', 'chat', 'projects']);

    const migrated = JSON.parse(webStorage().getItem(BOTTOM_NAV_STORAGE_KEY_V2) ?? 'null');
    expect(migrated).toMatchObject({ version: 2 });
    expect(migrated.slots.map((slot: { coreId: string }) => slot.coreId)).toEqual([
      'buddy',
      'chat',
      'projects',
    ]);
    expect(webStorage().getItem(BOTTOM_NAV_STORAGE_KEY_V1)).toBeNull();
  });

  it('keeps v1 data when the v2 migration write fails', async () => {
    const v1 = JSON.stringify(['buddy', 'tasks', 'make']);
    const storage: MemoryStorage = {
      getItem: (key) => (key === BOTTOM_NAV_STORAGE_KEY_V1 ? v1 : null),
      setItem: (key) => {
        if (key === BOTTOM_NAV_STORAGE_KEY_V2) {
          throw new Error('disk full');
        }
      },
      removeItem: vi.fn(),
    };
    setWebStorage(storage);

    expect(await loadBottomNavIds()).toEqual(['buddy', 'tasks', 'make']);
    expect(storage.getItem(BOTTOM_NAV_STORAGE_KEY_V1)).toBe(v1);
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('falls back to v1 when v2 is corrupt', async () => {
    webStorage().setItem(BOTTOM_NAV_STORAGE_KEY_V2, '{not json');
    webStorage().setItem(BOTTOM_NAV_STORAGE_KEY_V1, JSON.stringify(['buddy', 'chat']));

    expect(await loadBottomNavIds()).toEqual(['buddy', 'chat', 'make']);
  });

  it('normalizes partial v2 data instead of discarding it', async () => {
    webStorage().setItem(
      BOTTOM_NAV_STORAGE_KEY_V2,
      JSON.stringify({
        slots: [{ coreId: 'buddy', pinnedChannelId: 'ch_1' }],
        recentChannelIds: ['ch_1', 'ch_1', 42, 'ch_2'],
        checkInsMuted: true,
      })
    );

    const config = await loadBottomNavConfig();

    expect(config.slots).toHaveLength(3);
    expect(config.slots[0]).toEqual({ coreId: 'buddy', pinnedChannelId: 'ch_1' });
    expect(config.recentChannelIds).toEqual(['ch_1', 'ch_2']);
    expect(config.checkInsMuted).toBe(true);
  });

  it('keeps corrupt v1 untouched and returns defaults', async () => {
    webStorage().setItem(BOTTOM_NAV_STORAGE_KEY_V1, '{broken');

    expect(await loadBottomNavConfig()).toEqual(defaultBottomNavConfig());
    expect(webStorage().getItem(BOTTOM_NAV_STORAGE_KEY_V1)).toBe('{broken');
  });

  it('round-trips pins, recents and the check-ins mute through v2', async () => {
    const saved = await saveBottomNavConfig({
      ...defaultBottomNavConfig(),
      slots: [
        { coreId: 'chat', pinnedChannelId: 'ch_1' },
        { coreId: 'tasks', pinnedChannelId: null },
        { coreId: 'make', pinnedChannelId: 'ch_2' },
      ],
      recentChannelIds: ['ch_2', 'ch_1'],
      checkInsMuted: true,
    });

    expect(await loadBottomNavConfig()).toEqual(saved);
  });
});
