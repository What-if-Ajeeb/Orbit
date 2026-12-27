import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const SESSION_KEY = 'orbit.session.token';

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

/** Reads a session-scoped string, failing closed when storage is unavailable. */
export async function getSessionValue(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return getWebStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

/** Writes a session-scoped string. Callers handle native storage failures. */
export async function setSessionValue(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      getWebStorage()?.setItem(key, value);
    } catch {
      // Web storage can be unavailable in private browsing.
    }
    return;
  }

  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function removeSessionValue(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      getWebStorage()?.removeItem(key);
    } catch {
      // Ignore unavailable storage.
    }
    return;
  }

  await SecureStore.deleteItemAsync(key);
}

export async function getStoredSessionToken(): Promise<string | null> {
  return getSessionValue(SESSION_KEY);
}

export async function setStoredSessionToken(token: string): Promise<void> {
  await setSessionValue(SESSION_KEY, token);
}

export async function clearStoredSessionToken(): Promise<void> {
  await removeSessionValue(SESSION_KEY);
}
