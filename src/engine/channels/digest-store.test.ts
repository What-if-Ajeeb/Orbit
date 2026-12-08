import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { getChannelStore } from '@/engine/channels/store';

type TestDb = ReturnType<typeof openTestDatabase>;

const BASE = 1_800_000_000_000;

async function seedUser(db: TestDb, id = 1) {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, 'hash', 'salt', ?)`,
    id,
    'Ajeeb',
    `user${id}@example.com`,
    BASE
  );
}

async function insertMessage(
  db: TestDb,
  conversationId: number,
  role: 'user' | 'assistant',
  content: string,
  createdAt: number,
  meta: string | null = null
) {
  await db.runAsync(
    `INSERT INTO messages (user_id, conversation_id, role, content, meta, created_at)
     VALUES (1, ?, ?, ?, ?, ?)`,
    conversationId,
    role,
    content,
    meta,
    createdAt
  );
}

async function insertTask(
  db: TestDb,
  input: {
    id: string;
    conversationId: number;
    kind: string;
    status: string;
    attempts?: number;
  }
) {
  await db.runAsync(
    `INSERT INTO agent_tasks
       (id, user_id, conversation_id, kind, title, status, attempts, created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?)`,
    input.id,
    input.conversationId,
    input.kind,
    input.id,
    input.status,
    input.attempts ?? 0,
    BASE,
    BASE
  );
}

describe('channel digests', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('stores the owning agent and normalizes unknown owners to Master', async () => {
    const store = getChannelStore(db);

    const owned = await store.createChannel(1, {
      name: 'Owned',
      ownerAgentId: 'operations',
    });
    expect(owned.ownerAgentId).toBe('operations');

    const masterById = await store.createChannel(1, {
      name: 'Master by id',
      ownerAgentId: 'master',
    });
    expect(masterById.ownerAgentId).toBeNull();

    const unknown = await store.createChannel(1, {
      name: 'Unknown',
      ownerAgentId: 'not-an-agent',
    });
    expect(unknown.ownerAgentId).toBeNull();

    const updated = await store.updateChannel(1, owned.id, { ownerAgentId: 'writer' });
    expect(updated.ownerAgentId).toBe('writer');

    const cleared = await store.updateChannel(1, owned.id, { ownerAgentId: null });
    expect(cleared.ownerAgentId).toBeNull();
  });

  it('builds a digest from real facts only', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Ops' });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);
    const other = await store.createChannel(1, { name: 'Other' });
    const otherConversation = (
      await store.getOrCreateChannelConversation(1, other.id)
    ).conversationId;

    await insertMessage(db, conversationId, 'user', 'hello', BASE + 1000);
    await insertMessage(
      db,
      conversationId,
      'assistant',
      'SECRET-BODY-TEXT',
      BASE + 2000,
      JSON.stringify({ expectsReply: true })
    );
    await insertMessage(
      db,
      conversationId,
      'assistant',
      'welcome',
      BASE + 3000,
      JSON.stringify({ kind: 'welcome' })
    );
    await insertMessage(db, conversationId, 'assistant', 'later update', BASE + 4000);
    await store.markChannelRead(1, channel.id, BASE + 2500);

    await insertTask(db, { id: 't_wf', conversationId, kind: 'workflow', status: 'queued' });
    await insertTask(db, {
      id: 't_wait',
      conversationId,
      kind: 'turn',
      status: 'awaiting_approval',
    });
    await insertTask(db, {
      id: 't_retry',
      conversationId,
      kind: 'turn',
      status: 'running',
      attempts: 1,
    });
    await insertTask(db, { id: 't_run', conversationId, kind: 'turn', status: 'running' });
    await insertTask(db, {
      id: 't_done',
      conversationId,
      kind: 'workflow',
      status: 'completed',
    });
    await insertTask(db, {
      id: 't_other',
      conversationId: otherConversation,
      kind: 'workflow',
      status: 'queued',
    });

    await db.runAsync(
      `INSERT INTO agent_task_approvals
         (id, task_id, step_id, user_id, binding, state, operation_fingerprint,
          policy_version, created_at, updated_at)
       VALUES ('ap_pending', 't_wf', 's1', 1, '{}', 'pending', 'fp', 'v1', ?, ?)`,
      BASE,
      BASE
    );
    await db.runAsync(
      `INSERT INTO agent_task_approvals
         (id, task_id, step_id, user_id, binding, state, operation_fingerprint,
          policy_version, created_at, updated_at, resolved_at)
       VALUES ('ap_done', 't_wf', 's1', 1, '{}', 'approved', 'fp', 'v1', ?, ?, ?)`,
      BASE,
      BASE,
      BASE
    );
    await db.runAsync(
      `INSERT INTO agent_actions
         (id, user_id, conversation_id, agent_id, agent_name, kind, tool_name,
          status, title, fingerprint, created_at, updated_at)
       VALUES ('aa_wait', 1, ?, 'master', 'Master', 'tool', 'x', 'awaiting_approval', 'Do x', 'fp', ?, ?)`,
      conversationId,
      BASE,
      BASE
    );
    await db.runAsync(
      `INSERT INTO agent_actions
         (id, user_id, conversation_id, agent_id, agent_name, kind, tool_name,
          status, title, fingerprint, created_at, updated_at)
       VALUES ('aa_done', 1, ?, 'master', 'Master', 'tool', 'x', 'approved', 'Do x', 'fp', ?, ?)`,
      conversationId,
      BASE,
      BASE
    );

    expect(await store.getChannelDigest(1, channel.id)).toBeNull();

    const digest = await store.refreshChannelDigest(1, channel.id, BASE + 10_000);

    expect(digest).toMatchObject({
      channelId: channel.id,
      userId: 1,
      summary: '3 open tasks, 2 approvals waiting, 1 awaiting your reply, 1 unread',
      openItems: 3,
      pendingApprovals: 2,
      awaitingReply: 1,
      unread: 1,
      lastActivityAt: BASE + 4000,
      updatedAt: BASE + 10_000,
      source: 'system',
    });
    expect(digest?.summary).not.toContain('SECRET-BODY-TEXT');
    expect(await store.getChannelDigest(1, channel.id)).toEqual(digest);
  });

  it('clears awaiting-reply once the user answers', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Wait' });
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);

    await insertMessage(db, conversationId, 'user', 'question', BASE + 1000);
    await insertMessage(
      db,
      conversationId,
      'assistant',
      'follow up?',
      BASE + 2000,
      JSON.stringify({ expectsReply: true })
    );

    const before = await store.refreshChannelDigest(1, channel.id, BASE + 5000);
    expect(before?.awaitingReply).toBe(1);

    await insertMessage(db, conversationId, 'user', 'answer', BASE + 3000);
    const after = await store.refreshChannelDigest(1, channel.id, BASE + 6000);
    expect(after?.awaitingReply).toBe(0);
  });

  it('refreshes only missing or stale rows in the sweep', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Sweep' });
    await store.getOrCreateChannelConversation(1, channel.id);
    const now = BASE + 100_000_000;

    // Missing row is created by the sweep.
    expect(await store.refreshStaleChannelDigests(1, now)).toBe(1);
    expect(await store.getChannelDigest(1, channel.id)).toMatchObject({
      summary: 'Nothing pending',
      updatedAt: now,
    });

    // Fresh rows are left alone.
    await db.runAsync(
      `UPDATE channel_status SET summary = 'fresh-marker', updated_at = ?
       WHERE channel_id = ?`,
      now - 60_000,
      channel.id
    );
    expect(await store.refreshStaleChannelDigests(1, now)).toBe(0);
    expect(await store.getChannelDigest(1, channel.id)).toMatchObject({
      summary: 'fresh-marker',
    });

    // Stale rows are recomputed.
    await db.runAsync(
      `UPDATE channel_status SET updated_at = ? WHERE channel_id = ?`,
      now - 7 * 60 * 60 * 1000,
      channel.id
    );
    expect(await store.refreshStaleChannelDigests(1, now)).toBe(1);
    expect(await store.getChannelDigest(1, channel.id)).toMatchObject({
      summary: 'Nothing pending',
      updatedAt: now,
    });
  });

  it('does not refresh archived channels or other users’ channels', async () => {
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Gone' });
    await store.getOrCreateChannelConversation(1, channel.id);

    expect(await store.refreshChannelDigest(2, channel.id)).toBeNull();

    await store.archiveChannel(1, channel.id);
    expect(await store.refreshChannelDigest(1, channel.id)).toBeNull();
    expect(await store.getChannelDigest(1, channel.id)).toBeNull();
  });
});
