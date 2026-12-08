import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadBuddyChatContextEnabled, saveBuddyChatContextEnabled } from '@/engine/buddy/chat-settings';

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

function webStorage(): MemoryStorage {
  return (globalThis as { localStorage: MemoryStorage }).localStorage;
}

describe('Buddy chat context settings', () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    (globalThis as { localStorage: MemoryStorage }).localStorage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
      },
    };
  });

  it('defaults to enabled', async () => {
    expect(await loadBuddyChatContextEnabled()).toBe(true);
  });

  it('round-trips both values', async () => {
    expect(await saveBuddyChatContextEnabled(false)).toBe(false);
    expect(await loadBuddyChatContextEnabled()).toBe(false);
    expect(await saveBuddyChatContextEnabled(true)).toBe(true);
    expect(await loadBuddyChatContextEnabled()).toBe(true);
  });

  it('falls back to enabled for corrupt or unknown values', async () => {
    webStorage().setItem('orbit.buddy.chat-context.v1', JSON.stringify('yes'));
    expect(await loadBuddyChatContextEnabled()).toBe(true);
    webStorage().setItem('orbit.buddy.chat-context.v1', '{not-json');
    expect(await loadBuddyChatContextEnabled()).toBe(true);
  });
});
