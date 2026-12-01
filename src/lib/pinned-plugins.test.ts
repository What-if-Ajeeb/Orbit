import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadPinnedPluginIds, normalizePinnedPluginIds } from './pinned-plugins';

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

describe('legacy pinned plugin reader', () => {
  beforeEach(() => {
    (globalThis as { localStorage?: MemoryStorage }).localStorage = memoryStorage();
    secureStore.values.clear();
    vi.clearAllMocks();
  });

  function storage(): MemoryStorage {
    return (globalThis as { localStorage: MemoryStorage }).localStorage;
  }

  it('normalizes malformed values, removes duplicates, and caps the list', () => {
    const ids = Array.from({ length: 11 }, (_, index) => `plugin:${index}`);

    expect(
      normalizePinnedPluginIds([
        ...ids,
        'plugin:0',
        '',
        '   ',
        12,
        'has space',
        'x'.repeat(121),
      ])
    ).toEqual(ids.slice(0, 8));
    expect(normalizePinnedPluginIds(null)).toEqual([]);
  });

  it('preserves group order and ignores injected labels and unknown groups', () => {
    expect(
      normalizePinnedPluginIds({
        groups: [
          {
            id: 'everything',
            pluginIds: ['calendar', 'diagnostics'],
            label: 'Injected label',
            href: 'javascript:alert(1)',
          },
          { id: 'more', pluginIds: ['notes', 'calendar'] },
          { id: 'unknown', pluginIds: ['ignored'] },
        ],
      })
    ).toEqual(['calendar', 'diagnostics', 'notes']);
  });

  it('accepts the intermediate id-only shape', () => {
    expect(normalizePinnedPluginIds({ pinnedIds: ['calendar', 'notes'] })).toEqual([
      'calendar',
      'notes',
    ]);
  });

  it('loads the newest stored format without rewriting it', async () => {
    storage().setItem(
      'orbit.pinned-plugins.v2',
      JSON.stringify({
        version: 2,
        groups: [
          { id: 'everything', pluginIds: ['mail'] },
          { id: 'more', pluginIds: ['calendar'] },
        ],
      })
    );

    expect(await loadPinnedPluginIds()).toEqual(['mail', 'calendar']);
    expect(storage().getItem('orbit.pinned-plugins.v2')).toContain('calendar');
    expect(secureStore.setItemAsync).not.toHaveBeenCalled();
    expect(secureStore.deleteItemAsync).not.toHaveBeenCalled();
  });

  it('migrates the flat legacy list in order', async () => {
    storage().setItem(
      'orbit.pinned-plugins.v1',
      JSON.stringify(['calendar', 'notes'])
    );

    expect(await loadPinnedPluginIds()).toEqual(['calendar', 'notes']);
  });

  it('falls back to legacy storage when the current value is corrupt', async () => {
    storage().setItem('orbit.pinned-plugins.v2', '{not-json');
    storage().setItem('orbit.pinned-plugins.v1', JSON.stringify(['calendar']));

    expect(await loadPinnedPluginIds()).toEqual(['calendar']);
  });

  it('returns an empty list when nothing can be parsed', async () => {
    storage().setItem('orbit.pinned-plugins.v2', '{not-json');
    storage().setItem('orbit.pinned-plugins.v1', '[]');

    expect(await loadPinnedPluginIds()).toEqual([]);
  });
});
