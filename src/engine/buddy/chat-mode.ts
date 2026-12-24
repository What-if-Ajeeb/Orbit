import * as SecureStore from 'expo-secure-store';

/**
 * Device-level Buddy chat mode. When on, every Buddy surface lives inside the
 * chat area; when off, the Buddy panel, docked reactions and Buddy tools hide.
 */
export type BuddyChatMode = 'on' | 'off';

/** Inline Buddy surfaces rendered inside the chat area. */
export type BuddyChatPanel =
  | 'home'
  | 'profile'
  | 'collection'
  | 'customize'
  | 'evolve'
  | 'progress'
  | 'reactions'
  | 'tree';

const SETTINGS_KEY = 'orbit.buddy.chat-mode.v1';
const DEFAULT_MODE: BuddyChatMode = 'off';

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

function normalizeMode(value: unknown): BuddyChatMode {
  return value === 'on' || value === 'off' ? value : DEFAULT_MODE;
}

export async function loadBuddyChatMode(): Promise<BuddyChatMode> {
  try {
    const webStorage = getWebStorage();
    if (webStorage) {
      const raw = webStorage.getItem(SETTINGS_KEY);
      return raw ? normalizeMode(JSON.parse(raw)) : DEFAULT_MODE;
    }

    const raw = await SecureStore.getItemAsync(SETTINGS_KEY);
    return raw ? normalizeMode(JSON.parse(raw)) : DEFAULT_MODE;
  } catch (error) {
    console.warn('Could not load Buddy chat mode.', error);
    return DEFAULT_MODE;
  }
}

export async function saveBuddyChatMode(mode: BuddyChatMode): Promise<BuddyChatMode> {
  const normalized = normalizeMode(mode);
  const raw = JSON.stringify(normalized);

  const webStorage = getWebStorage();
  if (webStorage) {
    webStorage.setItem(SETTINGS_KEY, raw);
    return normalized;
  }

  await SecureStore.setItemAsync(SETTINGS_KEY, raw);
  return normalized;
}
