import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MASTER_AGENT } from '@/engine/permissions/agents';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { getChannelStore } from '@/engine/channels/store';
import {
  STATUS_OVERVIEW_MAX_CHANNELS,
  buildStatusOverview,
  deriveStatusScope,
  formatStatusOverview,
  parseStatusScopeArg,
  statusOverviewChipsFromContent,
} from '@/engine/channels/status';
import { channelsStatusTool } from '@/engine/channels/status-tools';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));

type TestDb = ReturnType<typeof openTestDatabase>;

/** Local-time builder so day-boundary logic is timezone-stable. */
function at(day: number, hour = 10) {
  return new Date(2026, 0, day, hour, 0, 0).getTime();
}

const NOW = at(5, 9);

async function seedUser(db: TestDb) {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
    NOW
  );
}

async function insertTask(
  db: TestDb,
  input: {
    id: string;
    conversationId: number | null;
    kind: string;
    status: string;
    title?: string;
    nextRunAt?: number | null;
  }
) {
  await db.runAsync(
    `INSERT INTO agent_tasks
       (id, user_id, conversation_id, kind, title, status, attempts, next_run_at,
        created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, ?, 0, ?, ?, ?)`,
    input.id,
    input.conversationId,
    input.kind,
    input.title ?? input.id,
    input.status,
    input.nextRunAt ?? null,
    NOW,
    NOW
  );
}

describe('status overview', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  async function seedChannels() {
    const store = getChannelStore(db);
    const research = await store.createChannel(1, {
      name: 'Research',
      purpose: 'Papers',
      ownerAgentId: 'research',
    });
    const master = await store.createChannel(1, { name: 'Inbox' });
    const writer = await store.createChannel(1, {
      name: 'Writing',
      ownerAgentId: 'writer',
    });
    const researchConversation = (
      await store.getOrCreateChannelConversation(1, research.id)
    ).conversationId;
    await insertTask(db, {
      id: 't_open',
      conversationId: researchConversation,
      kind: 'workflow',
      status: 'queued',
      title: 'Open research task',
    });
    return { research, master, writer, researchConversation };
  }

  it('scopes all channels to the asking agent or channel', async () => {
    const { research, master, writer } = await seedChannels();

    const all = await buildStatusOverview(db, 1, { kind: 'all' }, NOW);
    expect(all.channels.map((channel) => channel.name)).toEqual([
      'Research',
      'Inbox',
      'Writing',
    ]);
    const researchChannel = all.channels.find((c) => c.channelId === research.id);
    expect(researchChannel).toMatchObject({
      purpose: 'Papers',
      ownerAgentId: 'research',
      summary: '1 open task',
      deepLink: `/channels/${research.id}`,
    });

    const forResearch = await buildStatusOverview(
      db,
      1,
      { kind: 'agent', agentId: 'research' },
      NOW
    );
    expect(forResearch.channels.map((c) => c.channelId)).toEqual([research.id]);

    const forMaster = await buildStatusOverview(
      db,
      1,
      { kind: 'agent', agentId: 'master' },
      NOW
    );
    expect(forMaster.channels.map((c) => c.channelId)).toEqual([master.id]);

    const forWriterChannel = await buildStatusOverview(
      db,
      1,
      { kind: 'channel', channelId: writer.id },
      NOW
    );
    expect(forWriterChannel.channels.map((c) => c.channelId)).toEqual([writer.id]);
  });

  it('includes due and scheduled items only in scope all', async () => {
    await seedChannels();

    await db.runAsync(
      `INSERT INTO tasks (user_id, title, due_at, status, created_at, updated_at)
       VALUES (1, 'Pay rent', ?, 'open', ?, ?)`,
      at(5, 15),
      NOW,
      NOW
    );
    await db.runAsync(
      `INSERT INTO tasks (user_id, title, due_at, status, created_at, updated_at)
       VALUES (1, 'Call dentist', ?, 'open', ?, ?)`,
      at(6, 11),
      NOW,
      NOW
    );
    await db.runAsync(
      `INSERT INTO tasks (user_id, title, due_at, status, created_at, updated_at)
       VALUES (1, 'Yesterday thing', ?, 'open', ?, ?)`,
      at(4, 15),
      NOW,
      NOW
    );
    await db.runAsync(
      `INSERT INTO calendar_events
         (id, user_id, title, start_at, end_at, all_day, timezone, created_at, updated_at)
       VALUES ('ev_today', 1, 'Design review', ?, ?, 0, 'UTC', ?, ?)`,
      at(5, 18),
      at(5, 19),
      NOW,
      NOW
    );
    await insertTask(db, {
      id: 'sched_soon',
      conversationId: null,
      kind: 'scheduled',
      status: 'queued',
      title: 'Morning sweep',
      nextRunAt: at(5, 20),
    });
    await insertTask(db, {
      id: 'sched_late',
      conversationId: null,
      kind: 'scheduled',
      status: 'queued',
      title: 'Far future',
      nextRunAt: at(8, 20),
    });
    await insertTask(db, {
      id: 'sched_done',
      conversationId: null,
      kind: 'scheduled',
      status: 'completed',
      title: 'Done sweep',
      nextRunAt: at(5, 21),
    });

    const all = await buildStatusOverview(db, 1, { kind: 'all' }, NOW);
    expect(all.dueToday.map((item) => item.title)).toEqual(['Pay rent', 'Design review']);
    expect(all.dueTomorrow.map((item) => item.title)).toEqual(['Call dentist']);
    expect(all.scheduled.map((item) => item.title)).toEqual(['Morning sweep']);

    const text = formatStatusOverview(all);
    expect(text).toContain('Due today:');
    expect(text).toContain('- Pay rent (15:00)');
    expect(text).toContain('Due tomorrow:');
    expect(text).toContain('Scheduled:');
    expect(text).toContain('- Morning sweep (today 20:00)');

    const scoped = await buildStatusOverview(
      db,
      1,
      { kind: 'agent', agentId: 'research' },
      NOW
    );
    expect(scoped.dueToday).toEqual([]);
    expect(scoped.dueTomorrow).toEqual([]);
    expect(scoped.scheduled).toEqual([]);
    expect(formatStatusOverview(scoped)).not.toContain('Due today');
    expect(formatStatusOverview(scoped)).not.toContain('Scheduled:');
  });

  it('caps channels at twelve and channel lines at 160 chars', async () => {
    const store = getChannelStore(db);

    for (let index = 0; index < 13; index += 1) {
      await store.createChannel(1, {
        name: `Ch${index}`,
        purpose: index === 0 ? 'p'.repeat(200) : null,
      });
    }

    const overview = await buildStatusOverview(db, 1, { kind: 'all' }, NOW);
    expect(overview.channels).toHaveLength(STATUS_OVERVIEW_MAX_CHANNELS);

    const text = formatStatusOverview(overview);
    for (const line of text.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(160);
    }
    expect(text.split('\n').some((line) => line.endsWith('…'))).toBe(true);
  });

  it('parses scope args and derives scope from thread context', async () => {
    const { research, researchConversation } = await seedChannels();

    expect(parseStatusScopeArg({ scope: 'all' })).toEqual({ kind: 'all' });
    expect(parseStatusScopeArg({ scope: 'research' })).toEqual({
      kind: 'agent',
      agentId: 'research',
    });
    expect(parseStatusScopeArg({ scope: `channel:${research.id}` })).toEqual({
      kind: 'channel',
      channelId: research.id,
    });
    expect(parseStatusScopeArg({ scope: 'agent', agentId: 'writer' })).toEqual({
      kind: 'agent',
      agentId: 'writer',
    });
    expect(parseStatusScopeArg({})).toBeNull();

    await expect(
      deriveStatusScope(db, 1, { agentId: 'master', conversationId: researchConversation })
    ).resolves.toEqual({ kind: 'channel', channelId: research.id });
    await expect(
      deriveStatusScope(db, 1, { agentId: 'research', conversationId: null })
    ).resolves.toEqual({ kind: 'agent', agentId: 'research' });
    await expect(
      deriveStatusScope(db, 1, { agentId: 'master', conversationId: null })
    ).resolves.toEqual({ kind: 'all' });
  });

  it('extracts chips only from validated channels_status payloads', () => {
    const content = JSON.stringify({
      ok: true,
      overview: {
        channels: [
          { channelId: 'ch_1', name: 'Design', deepLink: '/channels/ch_1' },
          { channelId: 'ch_2', name: 'Evil', deepLink: 'https://evil.example/ch_2' },
        ],
      },
    });

    expect(statusOverviewChipsFromContent(content)).toEqual({
      channels: [{ channelId: 'ch_1', name: 'Design', deepLink: '/channels/ch_1' }],
    });
    expect(statusOverviewChipsFromContent('not-json')).toBeNull();
  });

  it('runs as a read-only tool with thread-derived scope', async () => {
    const { research } = await seedChannels();

    const inChannel = await channelsStatusTool.execute(
      {
        db,
        userId: 1,
      },
      {}
    );
    const inChannelParsed = JSON.parse(inChannel.content) as {
      overview: { scope: { kind: string }; channels: { name: string }[] };
    };
    expect(inChannelParsed.overview.scope).toEqual({ kind: 'all' });

    const specialist = await channelsStatusTool.execute(
      {
        db,
        userId: 1,
        agent: { ...MASTER_AGENT, id: 'research' },
      },
      {}
    );
    const specialistParsed = JSON.parse(specialist.content) as {
      overview: { scope: { kind: string; agentId?: string }; channels: unknown[] };
    };
    expect(specialistParsed.overview.scope).toEqual({
      kind: 'agent',
      agentId: 'research',
    });
    expect(specialistParsed.overview.channels).toHaveLength(1);

    const explicit = await channelsStatusTool.execute(
      { db, userId: 1 },
      { scope: `channel:${research.id}` }
    );
    const explicitParsed = JSON.parse(explicit.content) as {
      overview: { channels: { name: string }[] };
    };
    expect(explicitParsed.overview.channels.map((c) => c.name)).toEqual(['Research']);
  });
});
