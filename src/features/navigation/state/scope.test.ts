import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { EVERYTHING_SCOPE, getChannelStore } from '@/engine/channels';
import {
  QUICK_SWITCH_CHANNEL_LIMIT,
  buildQuickSwitchOptions,
  buildScopeOptions,
  parseStoredScope,
  resolveScopeAvailability,
  scopeForOption,
  scopeLabel,
  serializeScope,
  type ScopeSnapshot,
} from '@/features/navigation/state/scope';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

type TestDb = ReturnType<typeof openTestDatabase>;

const USER_ID = 1;

async function seedUser(db: TestDb): Promise<void> {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
    USER_ID,
    Date.now()
  );
}

async function loadSnapshot(db: TestDb): Promise<ScopeSnapshot> {
  const store = getChannelStore(db);
  const [sets, channels] = await Promise.all([
    store.listSets(USER_ID),
    store.listChannels(USER_ID),
  ]);

  return { sets, channels };
}

describe('Sets/Scope state', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('round-trips the selection through stored JSON and rejects garbage', () => {
    expect(parseStoredScope(serializeScope({ kind: 'channel', channelId: 'ch_1' }))).toEqual({
      kind: 'channel',
      channelId: 'ch_1',
    });
    expect(parseStoredScope(serializeScope(EVERYTHING_SCOPE))).toEqual(EVERYTHING_SCOPE);
    expect(parseStoredScope(null)).toEqual(EVERYTHING_SCOPE);
    expect(parseStoredScope('{not json')).toEqual(EVERYTHING_SCOPE);
    expect(parseStoredScope('{"kind":"set"}')).toEqual(EVERYTHING_SCOPE);
  });

  it('orders quick switch as Everything, the last five channels, then sets', () => {
    const snapshot = {
      sets: [
        { id: 'set_1', name: 'Work' },
        { id: 'set_2', name: 'Home' },
      ],
      channels: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({
        id,
        name: id.toUpperCase(),
      })),
    } as unknown as ScopeSnapshot;

    const options = buildQuickSwitchOptions(snapshot, [
      'c',
      'a',
      'c',
      'missing',
      'b',
      'd',
      'e',
      'f',
    ]);

    expect(options.map((option) => option.id)).toEqual([
      'everything',
      'c',
      'a',
      'b',
      'd',
      'e',
      'set_1',
      'set_2',
    ]);
    expect(options).toHaveLength(1 + QUICK_SWITCH_CHANNEL_LIMIT + 2);
    expect(scopeForOption({ id: 'set_1', label: 'Work', kind: 'set' })).toEqual({
      kind: 'set',
      setId: 'set_1',
    });
    expect(
      scopeForOption({ id: 'c', label: 'C', kind: 'channel' })
    ).toEqual({ kind: 'channel', channelId: 'c' });
    expect(
      scopeForOption({ id: 'everything', label: 'Everything', kind: 'everything' })
    ).toEqual(EVERYTHING_SCOPE);
  });

  it('keeps a saved set scope that still exists and labels it', async () => {
    const store = getChannelStore(db);
    const set = await store.createSet(USER_ID, { name: 'Work' });
    const snapshot = await loadSnapshot(db);
    const saved = { kind: 'set' as const, setId: set.id };

    expect(resolveScopeAvailability(saved, snapshot)).toEqual({
      scope: saved,
      notice: null,
    });
    expect(scopeLabel(saved, snapshot)).toBe('Work');
    expect(buildScopeOptions(snapshot)[0]).toEqual({
      id: 'everything',
      label: 'Everything',
      kind: 'everything',
    });
    expect(buildScopeOptions(snapshot)).toContainEqual({
      id: set.id,
      label: 'Work',
      kind: 'set',
    });
  });

  it('falls back to Everything with a notice when the set was archived', async () => {
    const store = getChannelStore(db);
    const set = await store.createSet(USER_ID, { name: 'Work' });
    const channel = await store.createChannel(USER_ID, { name: 'Design' });
    await store.assignChannelToSet(USER_ID, channel.id, set.id);

    await store.archiveSet(USER_ID, set.id);

    const snapshot = await loadSnapshot(db);
    const resolved = resolveScopeAvailability({ kind: 'set', setId: set.id }, snapshot);

    expect(resolved.scope).toEqual(EVERYTHING_SCOPE);
    expect(resolved.notice).toMatch(/set is no longer available/i);
  });

  it('falls back to Everything with a notice when the set was deleted', async () => {
    const store = getChannelStore(db);
    const set = await store.createSet(USER_ID, { name: 'Work' });

    await store.deleteSet(USER_ID, set.id);

    const snapshot = await loadSnapshot(db);
    const resolved = resolveScopeAvailability({ kind: 'set', setId: set.id }, snapshot);

    expect(resolved.scope).toEqual(EVERYTHING_SCOPE);
    expect(resolved.notice).toMatch(/set is no longer available/i);
  });

  it('falls back to Everything with a notice when the channel was archived', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(USER_ID, { name: 'Design' });

    await store.archiveChannel(USER_ID, channel.id);

    const snapshot = await loadSnapshot(db);
    const resolved = resolveScopeAvailability(
      { kind: 'channel', channelId: channel.id },
      snapshot
    );

    expect(resolved.scope).toEqual(EVERYTHING_SCOPE);
    expect(resolved.notice).toMatch(/channel is no longer available/i);
  });
});
