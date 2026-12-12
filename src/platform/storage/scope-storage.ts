import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/**
 * Non-secret UI preference: the last Sets/Scope selection. It lives next to the
 * session values because SecureStore (native) and localStorage (web) are the
 * app's only key-value stores; nothing here is sensitive.
 */
export const SCOPE_STORAGE_KEY = 'orbit.scope.v1';

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

/** Fails closed: unavailable storage simply means "no saved scope". */
export async function readScopePreference(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') {
      return getWebStorage()?.getItem(SCOPE_STORAGE_KEY) ?? null;
    }

    return await SecureStore.getItemAsync(SCOPE_STORAGE_KEY);
  } catch {
    return null;
  }
}

export async function writeScopePreference(value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      getWebStorage()?.setItem(SCOPE_STORAGE_KEY, value);
    } catch {
      // Web storage can be unavailable in private browsing.
    }
    return;
  }

  await SecureStore.setItemAsync(SCOPE_STORAGE_KEY, value);
}

export async function clearScopePreference(): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      getWebStorage()?.removeItem(SCOPE_STORAGE_KEY);
    } catch {
      // Ignore unavailable storage.
    }
    return;
  }

  await SecureStore.deleteItemAsync(SCOPE_STORAGE_KEY);
}
