import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { maybeBuildAiChannelDigest } from '@/engine/channels/digest-ai';
import { getChannelStore } from '@/engine/channels/store';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));

let mockAiEnabled = false;

vi.mock('@/engine/monitoring/settings', () => ({
  loadMonitorSettings: async () => ({ aiChannelDigests: mockAiEnabled }),
}));

type TestDb = ReturnType<typeof openTestDatabase>;

const BASE = 1_800_000_000_000;

describe('AI channel digests', () => {
  let db: TestDb;
  let channelId: string;

  beforeEach(async () => {
    mockAiEnabled = false;
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await db.runAsync(
      `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
       VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
      BASE
    );
    const store = getChannelStore(db);
    const channel = await store.createChannel(1, { name: 'Ops' });
    channelId = channel.id;
    const { conversationId } = await store.getOrCreateChannelConversation(1, channel.id);
    await db.runAsync(
      `INSERT INTO agent_tasks
         (id, user_id, conversation_id, kind, title, status, attempts, created_at, updated_at)
       VALUES ('t1', 1, ?, 'workflow', 'Open work', 'queued', 0, ?, ?)`,
      conversationId,
      BASE,
      BASE
    );
  });

  afterEach(() => {
    db.close();
  });

  it('does nothing while the setting is off', async () => {
    const generate = vi.fn(async () => 'rewritten');

    const result = await maybeBuildAiChannelDigest(db, 1, channelId, { generate });

    expect(result).toBeNull();
    expect(generate).not.toHaveBeenCalled();
  });

  it('rewrites the summary with AI while keeping verified counts', async () => {
    mockAiEnabled = true;
    const generate = vi.fn(async ({ systemSummary }: { systemSummary: string }) => {
      expect(systemSummary).toBe('1 open task');
      return ' One open task needs attention. ';
    });

    const result = await maybeBuildAiChannelDigest(db, 1, channelId, {
      now: BASE + 1000,
      generate,
    });

    expect(result).toMatchObject({
      summary: 'One open task needs attention.',
      openItems: 1,
      source: 'ai',
    });
  });

  it('rate-limits rewrites to one per hour per channel', async () => {
    mockAiEnabled = true;
    const first = vi.fn(async () => 'first rewrite');
    await maybeBuildAiChannelDigest(db, 1, channelId, {
      now: BASE + 1000,
      generate: first,
    });

    const second = vi.fn(async () => 'second rewrite');
    const result = await maybeBuildAiChannelDigest(db, 1, channelId, {
      now: BASE + 1000 + 60_000,
      generate: second,
    });

    expect(second).not.toHaveBeenCalled();
    expect(result?.summary).toBe('first rewrite');
    expect(result?.source).toBe('ai');
  });

  it('falls back to the system summary when generation fails', async () => {
    mockAiEnabled = true;
    const generate = vi.fn(async () => {
      throw new Error('provider down');
    });

    const result = await maybeBuildAiChannelDigest(db, 1, channelId, {
      now: BASE + 2000,
      generate,
    });

    expect(result).toMatchObject({ summary: '1 open task', source: 'system' });
  });
});
