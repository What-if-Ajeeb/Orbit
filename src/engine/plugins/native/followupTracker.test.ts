import { afterEach, describe, expect, it } from 'vitest';

import { SqlitePluginPersistence } from '@/engine/plugins/persistence';
import { PluginKeyValueStorage } from '@/engine/plugins/storage';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { listFollowups, readFollowup, recordReminder } from './followupStore';
import {
  dueReminder,
  stageFollowup,
  threadHasReply,
  trackingId,
  type FollowupRecord,
  type ThreadMessage,
} from './followupTrackerState';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 19, 12, 0);

function thread(overrides: Partial<ThreadMessage>[] = []): ThreadMessage[] {
  const base: ThreadMessage[] = [
    { id: 'sent-1', internalDate: NOW - 4 * DAY, isSent: true },
    { id: 'reply-1', internalDate: NOW - 3 * DAY, isSent: false },
  ];
  return base.map((message, index) => ({ ...message, ...(overrides[index] ?? {}) }));
}

function record(overrides: Partial<FollowupRecord> = {}): FollowupRecord {
  return {
    id: trackingId('thread-1', 'sent-1'),
    threadId: 'thread-1',
    sentMessageId: 'sent-1',
    recipient: 'maya@example.com',
    subject: 'Plan',
    sentAt: NOW - 4 * DAY,
    lastCheckedAt: NOW,
    dueAt: NOW - DAY,
    status: 'overdue',
    reminderCount: 0,
    lastReminderAt: null,
    ...overrides,
  };
}

const databases: ReturnType<typeof openTestDatabase>[] = [];

afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

async function realStorage() {
  const db = openTestDatabase();
  databases.push(db);
  await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  return {
    db,
    storage: new PluginKeyValueStorage(new SqlitePluginPersistence(db)),
  };
}

describe('follow-up thread detection', () => {
  it('does not treat the user’s sent message as a reply', () => {
    expect(threadHasReply([thread()[0]], 'sent-1')).toBe(false);
  });

  it('detects an incoming reply in the same thread', () => {
    expect(threadHasReply(thread(), 'sent-1')).toBe(true);
  });

  it('detects multiple replies', () => {
    expect(
      threadHasReply(
        [
          thread()[0],
          { id: 'reply-1', internalDate: NOW - 2 * DAY, isSent: false },
          { id: 'reply-2', internalDate: NOW - DAY, isSent: false },
        ],
        'sent-1'
      )
    ).toBe(true);
  });

  it('does not use subject matching: unrelated thread messages are separate input', () => {
    const unrelated: ThreadMessage[] = [
      { id: 'other-sent', internalDate: NOW, isSent: true },
    ];
    expect(threadHasReply(unrelated, 'sent-1')).toBe(false);
  });
});

describe('follow-up state', () => {
  const sent = {
    id: 'sent-1',
    threadId: 'thread-1',
    recipient: 'maya@example.com',
    subject: 'Plan',
    sentAt: NOW - 4 * DAY,
  };

  it('tracks a sent message with no reply', () => {
    const state = stageFollowup({
      previous: null,
      sent,
      messages: [thread()[0]],
      now: NOW,
    });

    expect(state.status).toBe('overdue');
    expect(state.reminderCount).toBe(0);
  });

  it('marks a replied thread complete', () => {
    const state = stageFollowup({ previous: null, sent, messages: thread(), now: NOW });
    expect(state.status).toBe('replied');
  });

  it('keeps dismissed state', () => {
    const dismissed = record({ status: 'dismissed' });
    expect(stageFollowup({ previous: dismissed, sent, messages: thread(), now: NOW }).status).toBe(
      'dismissed'
    );
  });

  it('mints one reminder per cycle', () => {
    const first = dueReminder(record(), NOW)!;
    expect(first.id).toBe(`${record().id}:reminder:1`);
    expect(dueReminder(first.record, NOW + 1_000)).toBeNull();
    expect(dueReminder(first.record, NOW + DAY)).not.toBeNull();
  });
});

describe('durable follow-up storage', () => {
  it('survives a restart and stays dismissed', async () => {
    const { db, storage } = await realStorage();
    const saved = record({ status: 'dismissed' });
    await storage.set('orbit.builtin.mail-assistant', saved.id, saved);

    const reloaded = new PluginKeyValueStorage(new SqlitePluginPersistence(db));
    expect(await readFollowup(reloaded, saved.id)).toEqual(saved);
    expect((await listFollowups(reloaded))[0]?.status).toBe('dismissed');
  });

  it('is idempotent under concurrent reminder creation', async () => {
    const { db, storage } = await realStorage();
    const saved = record();
    await storage.set('orbit.builtin.mail-assistant', saved.id, saved);

    const results = await Promise.all([
      recordReminder({ db, storage, record: saved, now: NOW }),
      recordReminder({ db, storage, record: saved, now: NOW }),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await readFollowup(storage, saved.id))?.reminderCount).toBe(1);
  });
});
