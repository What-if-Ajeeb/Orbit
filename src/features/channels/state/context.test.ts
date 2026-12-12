import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { getChannelStore } from '@/engine/channels/store';
import type { Channel, ChannelSet } from '@/engine/channels/types';
import { ChannelsProvider, useChannels } from '@/features/channels/state/context';

const session = vi.hoisted(() => ({
  db: null as unknown,
  userId: 1,
}));

vi.mock('expo-sqlite', () => ({
  useSQLiteContext: () => session.db,
}));

vi.mock('react-native', () => ({
  AppState: {
    addEventListener: () => ({ remove: () => undefined }),
  },
}));

vi.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: { id: session.userId } }),
}));

type TestDb = ReturnType<typeof openTestDatabase>;
type ChannelsValue = ReturnType<typeof useChannels>;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function seedUser(db: TestDb, id = 1, name = 'Ajeeb') {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, 'hash', 'salt', ?)`,
    id,
    name,
    `user${id}@example.com`,
    Date.now()
  );
}

let latest: ChannelsValue | null = null;

function Probe() {
  const value = useChannels();

  useEffect(() => {
    latest = value;
  });

  return null;
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) {
      return;
    }

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  throw new Error('Timed out waiting for the channels context.');
}

describe('channels context sets', () => {
  let db: TestDb;
  let root: Root | null = null;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
    session.db = db;
    session.userId = 1;
    latest = null;
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }

    db.close();
  });

  async function mount(): Promise<Root> {
    const created = createRoot();

    await act(async () => {
      created.render(createElement(ChannelsProvider, null, createElement(Probe)));
    });
    await waitFor(() => latest?.ready === true);

    return created;
  }

  it('exposes sets and reloads them after each mutation', async () => {
    root = await mount();
    expect(latest?.sets).toEqual([]);

    let work!: ChannelSet;
    await act(async () => {
      work = await latest!.createSet('Work', 'briefcase-outline');
    });
    expect(latest?.sets).toEqual([
      expect.objectContaining({ id: work.id, name: 'Work', icon: 'briefcase-outline' }),
    ]);

    let personal!: ChannelSet;
    await act(async () => {
      personal = await latest!.createSet('Personal');
    });
    expect(latest?.sets.map((set) => set.name)).toEqual(['Work', 'Personal']);

    await act(async () => {
      await latest!.renameSet(work.id, 'Job');
    });
    expect(latest?.sets.map((set) => set.name)).toEqual(['Job', 'Personal']);

    await act(async () => {
      await latest!.reorderSets([personal.id, work.id]);
    });
    expect(latest?.sets.map((set) => set.id)).toEqual([personal.id, work.id]);

    await act(async () => {
      await latest!.archiveSet(personal.id);
    });
    expect(latest?.sets.map((set) => set.id)).toEqual([work.id]);
    expect(
      (await getChannelStore(db).listSets(1, { includeArchived: true })).map(
        (set) => set.id
      )
    ).toEqual([personal.id, work.id]);
  });

  it('persists set membership through updateChannel and reloads channels', async () => {
    root = await mount();

    let set!: ChannelSet;
    let channel!: Channel;
    await act(async () => {
      set = await latest!.createSet('Work');
      channel = await latest!.createChannel({ name: 'Design' });
    });
    expect(latest?.channels[0]).toMatchObject({ id: channel.id, setId: null });

    let updated!: Channel;
    await act(async () => {
      updated = await latest!.updateChannel(channel.id, {
        name: 'Product',
        setId: set.id,
      });
    });
    expect(updated).toMatchObject({ name: 'Product', setId: set.id });
    expect(latest?.channels[0]).toMatchObject({ name: 'Product', setId: set.id });

    await act(async () => {
      await latest!.assignChannelToSet(channel.id, null);
    });
    expect(latest?.channels[0].setId).toBeNull();
  });

  it('moves a deleted set’s channels to ungrouped', async () => {
    root = await mount();

    let set!: ChannelSet;
    let channel!: Channel;
    await act(async () => {
      set = await latest!.createSet('Work');
      channel = await latest!.createChannel({ name: 'Design' });
      await latest!.assignChannelToSet(channel.id, set.id);
    });
    expect(latest?.channels[0].setId).toBe(set.id);

    await act(async () => {
      await latest!.deleteSet(set.id);
    });
    expect(latest?.sets).toEqual([]);
    expect(latest?.channels[0]).toMatchObject({ id: channel.id, setId: null });
    expect((await getChannelStore(db).getChannel(1, channel.id))?.setId).toBeNull();
  });

  it('keeps sets and membership scoped to the signed-in user', async () => {
    root = await mount();

    let work!: ChannelSet;
    let channel!: Channel;
    await act(async () => {
      work = await latest!.createSet('Work');
      channel = await latest!.createChannel({ name: 'Design' });
      await latest!.assignChannelToSet(channel.id, work.id);
    });

    await seedUser(db, 2, 'Other');
    session.userId = 2;
    await act(async () => {
      root?.render(createElement(ChannelsProvider, null, createElement(Probe)));
    });
    await waitFor(() => latest?.ready === true && latest?.sets.length === 0);
    expect(latest?.channels).toEqual([]);

    let otherChannel!: Channel;
    await act(async () => {
      otherChannel = await latest!.createChannel({ name: 'Other' });
    });
    await expect(latest!.assignChannelToSet(otherChannel.id, work.id)).rejects.toMatchObject(
      { code: 'not-found' }
    );

    expect((await getChannelStore(db).getChannel(1, channel.id))?.setId).toBe(work.id);
    expect((await getChannelStore(db).getChannel(2, otherChannel.id))?.setId).toBeNull();
  });
});
