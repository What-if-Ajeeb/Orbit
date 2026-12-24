import { beforeEach, describe, expect, it, vi } from 'vitest';

import { loadBuddyChatMode, saveBuddyChatMode } from '@/engine/buddy/chat-mode';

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

describe('Buddy chat mode', () => {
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

  it('defaults to off', async () => {
    expect(await loadBuddyChatMode()).toBe('off');
  });

  it('round-trips on and off', async () => {
    expect(await saveBuddyChatMode('on')).toBe('on');
    expect(await loadBuddyChatMode()).toBe('on');
    expect(await saveBuddyChatMode('off')).toBe('off');
    expect(await loadBuddyChatMode()).toBe('off');
  });

  it('falls back to off for corrupt or unknown values', async () => {
    webStorage().setItem('orbit.buddy.chat-mode.v1', JSON.stringify('maybe'));
    expect(await loadBuddyChatMode()).toBe('off');
    webStorage().setItem('orbit.buddy.chat-mode.v1', '{not-json');
    expect(await loadBuddyChatMode()).toBe('off');
  });
});
