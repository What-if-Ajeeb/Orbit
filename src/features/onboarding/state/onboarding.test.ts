import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ONBOARDING_VERSION,
  clearOnboardingCompletion,
  loadOnboardingFlag,
  parseOnboardingFlag,
  persistOnboardingCompletion,
  resolveOnboardingState,
} from '@/features/onboarding/state/onboarding';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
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

beforeEach(() => {
  (globalThis as { localStorage?: MemoryStorage }).localStorage = memoryStorage();
});

describe('parseOnboardingFlag', () => {
  it('accepts the current version', () => {
    expect(parseOnboardingFlag(String(ONBOARDING_VERSION))).toBe(true);
  });

  it('accepts a newer version so a downgrade does not replay onboarding', () => {
    expect(parseOnboardingFlag(String(ONBOARDING_VERSION + 1))).toBe(true);
  });

  it('rejects missing, older, and malformed values', () => {
    expect(parseOnboardingFlag(null)).toBe(false);
    expect(parseOnboardingFlag('')).toBe(false);
    expect(parseOnboardingFlag('0')).toBe(false);
    expect(parseOnboardingFlag('1abc')).toBe(false);
    expect(parseOnboardingFlag('-1')).toBe(false);
  });
});

describe('resolveOnboardingState', () => {
  it('shows onboarding on a fresh install', () => {
    expect(
      resolveOnboardingState({ storedValue: null, localAccountCount: 0 })
    ).toEqual({ completed: false, persistCompletion: false });
  });

  it('honours a stored completion flag even without an account', () => {
    expect(
      resolveOnboardingState({
        storedValue: String(ONBOARDING_VERSION),
        localAccountCount: 0,
      })
    ).toEqual({ completed: true, persistCompletion: false });
  });

  it('silently migrates an existing account that has no flag', () => {
    expect(
      resolveOnboardingState({ storedValue: null, localAccountCount: 2 })
    ).toEqual({ completed: true, persistCompletion: true });
  });

  it('does not trap existing users when the account lookup fails', () => {
    expect(
      resolveOnboardingState({ storedValue: null, localAccountCount: null })
    ).toEqual({ completed: true, persistCompletion: false });
  });

  it('treats a malformed flag as missing', () => {
    expect(
      resolveOnboardingState({ storedValue: 'not-a-version', localAccountCount: 0 })
    ).toEqual({ completed: false, persistCompletion: false });
  });
});

describe('onboarding flag persistence', () => {
  it('writes and clears the versioned completion flag', async () => {
    expect(await loadOnboardingFlag()).toBeNull();

    await persistOnboardingCompletion();
    expect(await loadOnboardingFlag()).toBe(String(ONBOARDING_VERSION));

    await clearOnboardingCompletion();
    expect(await loadOnboardingFlag()).toBeNull();
  });
});
