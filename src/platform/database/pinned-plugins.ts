/**
 * @deprecated Read-only legacy pin storage. It exists only so the v21 → v22
 * channel migration can import `orbit.pinned-plugins.v2` without rewriting it.
 * New UI code must use `src/lib/channels` instead.
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const PINNED_PLUGINS_KEY = 'orbit.pinned-plugins.v2';
const LEGACY_PINNED_PLUGINS_KEY = 'orbit.pinned-plugins.v1';
const MAX_PINNED_PLUGINS = 8;
const MAX_PLUGIN_ID_LENGTH = 120;
const GROUP_IDS = ['everything', 'more'] as const;

type PinnedPluginGroupId = (typeof GROUP_IDS)[number];

type WebStorage = {
  getItem: (key: string) => string | null;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

function normalizePluginId(candidate: unknown): string | null {
  if (
    typeof candidate !== 'string' ||
    !candidate.trim() ||
    candidate.length > MAX_PLUGIN_ID_LENGTH ||
    /\s/.test(candidate)
  ) {
    return null;
  }

  return candidate;
}

function isGroupId(candidate: unknown): candidate is PinnedPluginGroupId {
  return GROUP_IDS.find((id) => id === candidate) !== undefined;
}

/**
 * Reads the old flat list or group object in its original order. Group order is
 * everything → more, and duplicate or malformed ids are dropped.
 */
export function normalizePinnedPluginIds(value: unknown): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();

  const addPlugin = (candidate: unknown) => {
    if (ids.length >= MAX_PINNED_PLUGINS) {
      return;
    }

    const pluginId = normalizePluginId(candidate);

    if (!pluginId || seen.has(pluginId)) {
      return;
    }

    seen.add(pluginId);
    ids.push(pluginId);
  };

  const addGroup = (groupId: unknown, plugins: unknown) => {
    if (!isGroupId(groupId) || !Array.isArray(plugins)) {
      return;
    }

    for (const pluginId of plugins) {
      addPlugin(pluginId);
    }
  };

  if (Array.isArray(value)) {
    for (const pluginId of value) {
      addPlugin(pluginId);
    }

    return ids;
  }

  if (!value || typeof value !== 'object') {
    return ids;
  }

  const record = value as Record<string, unknown>;

  if (Array.isArray(record.groups)) {
    for (const rawGroup of record.groups) {
      if (!rawGroup || typeof rawGroup !== 'object') {
        continue;
      }

      const group = rawGroup as Record<string, unknown>;
      addGroup(group.id, group.pluginIds);
    }
  } else if (Array.isArray(record.pinnedIds)) {
    for (const pluginId of record.pinnedIds) {
      addPlugin(pluginId);
    }
  }

  return ids;
}

async function readStoredValue(key: string): Promise<string | null> {
  try {
    return Platform.OS === 'web'
      ? getWebStorage()?.getItem(key) ?? null
      : await SecureStore.getItemAsync(key);
  } catch (error) {
    console.warn('Could not read legacy pinned plugins.', error);
    return null;
  }
}

/**
 * Returns the ordered plugin ids from the newest stored format, falling back to
 * the v1 flat list. This function never writes or deletes the legacy keys.
 */
export async function loadPinnedPluginIds(): Promise<string[]> {
  for (const key of [PINNED_PLUGINS_KEY, LEGACY_PINNED_PLUGINS_KEY]) {
    const raw = await readStoredValue(key);

    if (!raw) {
      continue;
    }

    try {
      return normalizePinnedPluginIds(JSON.parse(raw));
    } catch (error) {
      console.warn('Could not parse legacy pinned plugins.', error);
    }
  }

  return [];
}
