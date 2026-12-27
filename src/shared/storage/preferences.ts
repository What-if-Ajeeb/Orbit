import * as SecureStore from 'expo-secure-store';
import type { SQLiteStorage as SQLiteStorageType } from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

/**
 * Non-sensitive preference storage. Preferences live in a small SQLite
 * key-value database instead of SecureStore so app startup does not touch the
 * keychain/keystore for flags, layout choices or theme mode.
 *
 * Existing installs are migrated one key at a time: the first read that misses
 * SQLite checks SecureStore once, copies the value over and deletes the legacy
 * entry. A marker key records that the fallback check is done, so later launches
 * never query SecureStore again.
 */
const PREFERENCES_DATABASE = 'orbit-preferences.db';
const LEGACY_CHECKED_PREFIX = 'orbit.storage.legacy-checked.v1:';

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

let nativeStoragePromise: Promise<SQLiteStorageType> | null = null;

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

function isWeb(): boolean {
  return Platform.OS === 'web';
}

function getNativeStorage(): Promise<SQLiteStorageType> {
  if (!nativeStoragePromise) {
    // Loaded lazily so web builds never evaluate the native SQLite module.
    nativeStoragePromise = import('expo-sqlite/kv-store')
      .then((module) => new module.SQLiteStorage(PREFERENCES_DATABASE))
      .catch((error: unknown) => {
        nativeStoragePromise = null;
        throw error;
      });
  }

  return nativeStoragePromise;
}

async function readLegacySecureValue(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function removeLegacySecureValue(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // The legacy copy is best effort; SQLite is now authoritative.
  }
}

async function markLegacyChecked(
  store: SQLiteStorageType,
  key: string
): Promise<void> {
  try {
    await store.setItemAsync(`${LEGACY_CHECKED_PREFIX}${key}`, '1');
  } catch {
    // Worst case the legacy lookup runs again next launch.
  }
}

export async function getPreference(key: string): Promise<string | null> {
  if (isWeb()) {
    try {
      return getWebStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  let store: SQLiteStorageType;
  let current: string | null;

  try {
    store = await getNativeStorage();
    current = await store.getItemAsync(key);
  } catch {
    return readLegacySecureValue(key);
  }

  if (current !== null) {
    return current;
  }

  try {
    const legacyChecked = await store.getItemAsync(`${LEGACY_CHECKED_PREFIX}${key}`);

    if (legacyChecked !== null) {
      return null;
    }
  } catch {
    return readLegacySecureValue(key);
  }

  const legacy = await readLegacySecureValue(key);

  if (legacy !== null) {
    try {
      await store.setItemAsync(key, legacy);
    } catch {
      // Leave the SecureStore copy untouched so a later launch can retry.
      return legacy;
    }

    await markLegacyChecked(store, key);
    await removeLegacySecureValue(key);
    return legacy;
  }

  await markLegacyChecked(store, key);
  return null;
}

export async function setPreference(key: string, value: string): Promise<void> {
  if (isWeb()) {
    const storage = getWebStorage();

    if (!storage) {
      throw new Error('Web storage is unavailable.');
    }

    storage.setItem(key, value);
    return;
  }

  try {
    const store = await getNativeStorage();
    await store.setItemAsync(key, value);
  } catch {
    // Keep preferences working even if the SQLite preference store cannot open.
    // Drop the "legacy checked" marker so the fallback value is migrated once
    // SQLite is available again.
    try {
      const store = await getNativeStorage();
      await store.removeItemAsync(`${LEGACY_CHECKED_PREFIX}${key}`);
    } catch {
      // SQLite is unavailable; SecureStore remains the only copy for now.
    }

    await SecureStore.setItemAsync(key, value);
  }
}

export async function removePreference(key: string): Promise<void> {
  if (isWeb()) {
    getWebStorage()?.removeItem(key);
    return;
  }

  let store: SQLiteStorageType;

  try {
    store = await getNativeStorage();
  } catch {
    await removeLegacySecureValue(key);
    return;
  }

  let removeError: unknown = null;

  try {
    await store.removeItemAsync(key);
  } catch (error) {
    removeError = error;
  }

  await removeLegacySecureValue(key);
  await markLegacyChecked(store, key);

  if (removeError) {
    throw removeError;
  }
}
