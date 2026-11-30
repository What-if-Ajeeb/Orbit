import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Device-level opt-in for letting Buddy see a redacted excerpt of the current
 * chat when the user asks Buddy by name. Default is ON; reactions and the
 * agent's own prompt are unaffected.
 */
const SETTINGS_KEY = 'orbit.buddy.chat-context.v1';
const DEFAULT_ENABLED = true;

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

function normalizeEnabled(value: unknown): boolean {
  return typeof value === 'boolean' ? value : DEFAULT_ENABLED;
}

export async function loadBuddyChatContextEnabled(): Promise<boolean> {
  try {
    if (Platform.OS === 'web') {
      const raw = getWebStorage()?.getItem(SETTINGS_KEY);
      return raw ? normalizeEnabled(JSON.parse(raw)) : DEFAULT_ENABLED;
    }

    const raw = await SecureStore.getItemAsync(SETTINGS_KEY);
    return raw ? normalizeEnabled(JSON.parse(raw)) : DEFAULT_ENABLED;
  } catch (error) {
    console.warn('Could not load Buddy chat context settings.', error);
    return DEFAULT_ENABLED;
  }
}

export async function saveBuddyChatContextEnabled(enabled: boolean): Promise<boolean> {
  const normalized = normalizeEnabled(enabled);
  const raw = JSON.stringify(normalized);

  if (Platform.OS === 'web') {
    getWebStorage()?.setItem(SETTINGS_KEY, raw);
    return normalized;
  }

  await SecureStore.setItemAsync(SETTINGS_KEY, raw);
  return normalized;
}
