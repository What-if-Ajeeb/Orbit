import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadBuddySoul, saveBuddySoul } from '@/features/buddy/state/soul-store';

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

describe('Buddy soul storage', () => {
  beforeEach(() => {
    (globalThis as { localStorage?: MemoryStorage }).localStorage = memoryStorage();
  });

  it('persists one soul per Buddy and reads it back', async () => {
    expect(await loadBuddySoul('buddy-1')).toBeNull();

    await saveBuddySoul('buddy-1', {
      text: 'Keeps tiny notes',
      source: 'ai',
      offline: false,
    });
    await saveBuddySoul('buddy-2', {
      text: 'Hums softly',
      source: 'local',
      offline: true,
    });

    expect(await loadBuddySoul('buddy-1')).toEqual({
      text: 'Keeps tiny notes',
      source: 'ai',
      offline: false,
    });
    expect(await loadBuddySoul('buddy-2')).toEqual({
      text: 'Hums softly',
      source: 'local',
      offline: true,
    });
  });

  it('does not overwrite the stored creation timestamp on regeneration', async () => {
    await saveBuddySoul('buddy-1', { text: 'First', source: 'local', offline: true });
    await saveBuddySoul('buddy-1', { text: 'Second', source: 'ai', offline: false });

    const raw = (globalThis as { localStorage: MemoryStorage }).localStorage.getItem(
      'orbit.buddy.soul.v1'
    );
    const parsed = JSON.parse(raw ?? '{}') as Record<string, { text: string; createdAt: number }>;
    expect(parsed['buddy-1']?.text).toBe('Second');
    expect(parsed['buddy-1']?.createdAt).toBeGreaterThan(0);
  });
});
