import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import {
  BOTTOM_NAV_DEFAULT_IDS,
  BOTTOM_NAV_SLOT_COUNT,
  NAV_DESTINATION_ID_MAX_LENGTH,
  defaultNavSlotPreferences,
  navIdsFromSlotPreferences,
  normalizeNavSlotPreferences,
  slotPreferencesFromNavIds,
  type BottomNavSlotPreference,
} from '@/features/navigation/state/bottom-navigation';

/** v1 stored a flat ID array; v2 stores slots, recents and attention preferences. */
export const BOTTOM_NAV_STORAGE_KEY_V1 = 'orbit.bottom-navigation.v1';
export const BOTTOM_NAV_STORAGE_KEY_V2 = 'orbit.bottom-navigation.v2';

export const RECENT_CHANNEL_LIMIT = 5;

export type StoredBottomNavConfig = {
  version: 2;
  slots: BottomNavSlotPreference[];
  /** Most recently opened channels, newest first, at most five. */
  recentChannelIds: string[];
  /** Hides check-in-only unread from the chat dot. */
  checkInsMuted: boolean;
};

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

async function readRaw(key: string): Promise<string | null> {
  return Platform.OS === 'web'
    ? getWebStorage()?.getItem(key) ?? null
    : await SecureStore.getItemAsync(key);
}

async function writeRaw(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    const storage = getWebStorage();

    if (!storage) {
      throw new Error('Web storage is unavailable.');
    }

    storage.setItem(key, value);
    return;
  }

  await SecureStore.setItemAsync(key, value);
}

async function removeRaw(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    getWebStorage()?.removeItem(key);
    return;
  }

  await SecureStore.deleteItemAsync(key);
}

export function defaultBottomNavConfig(): StoredBottomNavConfig {
  return {
    version: 2,
    slots: defaultNavSlotPreferences(),
    recentChannelIds: [],
    checkInsMuted: false,
  };
}

export function normalizeRecentChannelIds(value: unknown): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];

  if (Array.isArray(value)) {
    for (const candidate of value) {
      if (
        typeof candidate !== 'string' ||
        !candidate.trim() ||
        candidate.length > NAV_DESTINATION_ID_MAX_LENGTH ||
        seen.has(candidate)
      ) {
        continue;
      }

      seen.add(candidate);
      ids.push(candidate);

      if (ids.length >= RECENT_CHANNEL_LIMIT) {
        break;
      }
    }
  }

  return ids;
}

/**
 * Accepts a v1 ID array, a full v2 object, or partial/corrupt data. Slots are
 * always exactly three; missing or duplicated entries fall back to defaults.
 */
export function normalizeStoredNavConfig(value: unknown): StoredBottomNavConfig {
  const record =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as {
          slots?: unknown;
          ids?: unknown;
          recentChannelIds?: unknown;
          checkInsMuted?: unknown;
        })
      : null;

  const slotSource = record ? record.slots ?? record.ids : value;

  return {
    version: 2,
    slots: normalizeNavSlotPreferences(slotSource),
    recentChannelIds: normalizeRecentChannelIds(record?.recentChannelIds),
    checkInsMuted: record?.checkInsMuted === true,
  };
}

/**
 * Reads v2, falling back to v1 when v2 is missing or unreadable. A successful
 * migration writes v2 before removing v1; a failed write leaves v1 untouched so
 * the next launch retries instead of losing the saved slots.
 */
export async function loadBottomNavConfig(): Promise<StoredBottomNavConfig> {
  try {
    const rawV2 = await readRaw(BOTTOM_NAV_STORAGE_KEY_V2);

    if (rawV2 !== null) {
      try {
        return normalizeStoredNavConfig(JSON.parse(rawV2));
      } catch {
        // Corrupt v2 falls through to v1, the last known good copy.
      }
    }

    const rawV1 = await readRaw(BOTTOM_NAV_STORAGE_KEY_V1);

    if (rawV1 === null) {
      return defaultBottomNavConfig();
    }

    let migrated: StoredBottomNavConfig;

    try {
      migrated = normalizeStoredNavConfig(JSON.parse(rawV1));
    } catch (error) {
      console.warn('Could not read bottom navigation v1 data.', error);
      return defaultBottomNavConfig();
    }

    try {
      await writeRaw(BOTTOM_NAV_STORAGE_KEY_V2, JSON.stringify(migrated));
      await removeRaw(BOTTOM_NAV_STORAGE_KEY_V1);
    } catch (error) {
      console.warn('Could not migrate bottom navigation storage.', error);
    }

    return migrated;
  } catch (error) {
    console.warn('Could not load bottom navigation.', error);
    return defaultBottomNavConfig();
  }
}

export async function saveBottomNavConfig(
  config: StoredBottomNavConfig
): Promise<StoredBottomNavConfig> {
  const normalized = normalizeStoredNavConfig(config);

  await writeRaw(BOTTOM_NAV_STORAGE_KEY_V2, JSON.stringify(normalized));

  // v2 is now authoritative; a stale v1 copy must not resurface later.
  try {
    await removeRaw(BOTTOM_NAV_STORAGE_KEY_V1);
  } catch {
    // Leaving v1 behind is harmless once v2 exists.
  }

  return normalized;
}

export async function clearBottomNavConfig(): Promise<void> {
  await removeRaw(BOTTOM_NAV_STORAGE_KEY_V2);

  try {
    await removeRaw(BOTTOM_NAV_STORAGE_KEY_V1);
  } catch {
    // v1 is only a migration source; an unreadable store means there is none.
  }
}

/**
 * Only the stable IDs are stored. Availability is resolved against the current
 * built-in/plugin/channel catalog on every load so a removed destination cannot
 * inject a URL.
 */
export function normalizeStoredNavIds(value: unknown): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];

  if (Array.isArray(value)) {
    for (const candidate of value) {
      if (
        typeof candidate === 'string' &&
        candidate.length > 0 &&
        candidate.length <= NAV_DESTINATION_ID_MAX_LENGTH &&
        !seen.has(candidate)
      ) {
        seen.add(candidate);
        ids.push(candidate);
      }
    }
  }

  for (const fallback of BOTTOM_NAV_DEFAULT_IDS) {
    if (ids.length >= BOTTOM_NAV_SLOT_COUNT) {
      break;
    }

    if (!seen.has(fallback)) {
      seen.add(fallback);
      ids.push(fallback);
    }
  }

  return ids.slice(0, BOTTOM_NAV_SLOT_COUNT);
}

/** Compatibility wrappers over v2 for callers that only deal in visible IDs. */
export async function loadBottomNavIds(): Promise<string[]> {
  return navIdsFromSlotPreferences((await loadBottomNavConfig()).slots);
}

export async function saveBottomNavIds(ids: readonly string[]): Promise<string[]> {
  const current = await loadBottomNavConfig();
  const saved = await saveBottomNavConfig({
    ...current,
    slots: slotPreferencesFromNavIds(ids),
  });

  return navIdsFromSlotPreferences(saved.slots);
}

export async function clearBottomNavIds(): Promise<void> {
  await clearBottomNavConfig();
}
