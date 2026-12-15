import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';
// The migration must use the canonical channel name rules, not a copy.
/* eslint-disable import/no-restricted-paths */
import {
  MAX_CHANNELS,
  channelNameKey,
  fitChannelName,
  normalizeChannelName,
} from '@/engine/channels/types';
/* eslint-enable import/no-restricted-paths */

export type LegacyChannelSeed = {
  pluginId: string;
  name: string;
};

type UserRow = { id: number };
type PluginRow = { plugin_id: string; name: string };
type ChannelRow = { id: string; name: string; position: number };

function humanizePluginId(pluginId: string): string {
  const words = pluginId
    .replace(/[._:/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!words) {
    return 'Channel';
  }

  return words.charAt(0).toUpperCase() + words.slice(1);
}

function withSuffix(base: string, suffix: number): string {
  const ending = ` (${suffix})`;
  return `${fitChannelName(base).slice(0, Math.max(1, 40 - ending.length)).trim()}${ending}`;
}

function uniqueName(base: string, used: Set<string>): string {
  const root = fitChannelName(base) || 'Channel';
  let candidate = root;
  let suffix = 2;

  while (used.has(channelNameKey(candidate))) {
    candidate = withSuffix(root, suffix);
    suffix += 1;
  }

  used.add(channelNameKey(candidate));
  return candidate;
}

/**
 * Builds the deterministic channel seeds from the old flat pin list. The old
 * group order is preserved by the caller; duplicate plugin ids are ignored.
 */
export function buildLegacyChannelSeeds(
  pluginIds: readonly string[],
  pluginNames: ReadonlyMap<string, string>,
  limit = MAX_CHANNELS
): LegacyChannelSeed[] {
  const seenPlugins = new Set<string>();
  const usedNames = new Set<string>();
  const seeds: LegacyChannelSeed[] = [];

  for (const rawPluginId of pluginIds) {
    if (seeds.length >= limit) {
      break;
    }

    const pluginId = normalizeChannelName(rawPluginId);

    if (!pluginId || seenPlugins.has(pluginId)) {
      continue;
    }

    seenPlugins.add(pluginId);
    const declared = normalizeChannelName(pluginNames.get(pluginId) ?? '');
    const name = uniqueName(declared || humanizePluginId(pluginId), usedNames);

    seeds.push({ pluginId, name });
  }

  return seeds;
}

/**
 * One-time, idempotent migration from `orbit.pinned-plugins.v2` into the
 * channels table. The SecureStore key is only read by the caller and is never
 * rewritten here. Every insert happens in one transaction so a failure leaves
 * the legacy data and the previous schema version untouched.
 */
export async function migratePinnedPluginsToChannels(
  db: SQLiteDatabase,
  input: {
    pinnedPluginIds: readonly string[];
    now?: number;
  }
): Promise<number> {
  if (input.pinnedPluginIds.length === 0) {
    return 0;
  }

  const users = await db.getAllAsync<UserRow>('SELECT id FROM users ORDER BY id ASC');

  if (users.length === 0) {
    return 0;
  }

  const pluginRows = await db.getAllAsync<PluginRow>(
    'SELECT plugin_id, name FROM plugin_records'
  );
  const pluginNames = new Map(pluginRows.map((row) => [row.plugin_id, row.name]));
  const seeds = buildLegacyChannelSeeds(input.pinnedPluginIds, pluginNames);

  if (seeds.length === 0) {
    return 0;
  }

  const createdAt = input.now ?? Date.now();
  let inserted = 0;

  await runInTransaction(db, async () => {
    for (const user of users) {
      const existing = await db.getAllAsync<ChannelRow>(
        'SELECT id, name, position FROM channels WHERE user_id = ?',
        user.id
      );
      const existingIds = new Set(existing.map((row) => row.id));
      const usedNames = new Set(existing.map((row) => channelNameKey(row.name)));
      let position = existing.reduce(
        (highest, row) => Math.max(highest, row.position),
        -1
      );
      let count = existing.length;

      for (const seed of seeds) {
        if (count >= MAX_CHANNELS) {
          break;
        }

        const id = `legacy:${user.id}:${seed.pluginId}`;

        if (existingIds.has(id)) {
          continue;
        }

        const name = uniqueName(seed.name, usedNames);
        const result = await db.runAsync(
          `INSERT OR IGNORE INTO channels
             (id, user_id, name, plugin_id, position, muted, last_read_at, archived_at, created_at)
           VALUES (?, ?, ?, ?, ?, 0, NULL, NULL, ?)`,
          id,
          user.id,
          name,
          seed.pluginId,
          position + 1,
          createdAt
        );

        if (result.changes > 0) {
          position += 1;
          count += 1;
          inserted += 1;
          existingIds.add(id);
        }
      }
    }
  });

  return inserted;
}
