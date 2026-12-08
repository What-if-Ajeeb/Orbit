import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase } from '@/testing/node-sqlite';

import { scanMonitorSources } from '@/engine/monitoring/sources';
import { DEFAULT_MONITOR_SETTINGS, type MonitorFinding } from '@/engine/monitoring/types';

type TestDb = ReturnType<typeof openTestDatabase>;

const externalMocks = vi.hoisted(() => ({
  scanGmailSource: vi.fn(),
}));

vi.mock('@/engine/monitoring/external-sources', () => ({
  scanGmailSource: externalMocks.scanGmailSource,
}));

const NOW = new Date(2026, 0, 2, 12, 0, 0).getTime();
const H = 60 * 60 * 1000;
const ENABLED_SETTINGS = { ...DEFAULT_MONITOR_SETTINGS, enabled: true };

async function seedUser(db: TestDb) {
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (1, 'Ajeeb', 'ajeeb@example.com', 'hash', 'salt', ?)`,
    NOW
  );
}

async function insertTask(
  db: TestDb,
  id: number,
  title: string,
  dueAt: number,
  status = 'open',
  remindAt: number | null = null
) {
  await db.runAsync(
    `INSERT INTO tasks
       (id, user_id, title, due_at, remind_at, status, created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?)`,
    id,
    title,
    dueAt,
    remindAt,
    status,
    NOW - 2 * H,
    NOW - H
  );
}

async function insertCalendarEvent(
  db: TestDb,
  id: string,
  title: string,
  startAt: number,
  endAt: number,
  allDay = false
) {
  await db.runAsync(
    `INSERT INTO calendar_events
       (id, user_id, title, start_at, end_at, all_day, timezone, source,
        created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, ?, 'UTC', 'orbit', ?, ?)`,
    id,
    title,
    startAt,
    endAt,
    allDay ? 1 : 0,
    NOW - 2 * H,
    NOW - H
  );
}

async function insertAgentTask(
  db: TestDb,
  id: string,
  status: string,
  kind = 'workflow',
  toolName: string | null = null
) {
  await db.runAsync(
    `INSERT INTO agent_tasks
       (id, user_id, title, status, kind, conversation_id, created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, NULL, ?, ?)`,
    id,
    `Task ${id}`,
    status,
    kind,
    NOW - 8 * H,
    NOW - 7 * H
  );

  if (toolName) {
    await db.runAsync(
      `INSERT INTO agent_task_attempts
         (id, task_id, attempt, tool_name, status, started_at)
       VALUES (?, ?, 1, ?, 'failed', ?)`,
      `attempt_${id}`,
      id,
      toolName,
      NOW - 7 * H
    );
  }
}

async function insertConversation(
  db: TestDb,
  id: number,
  title: string,
  channelId: string | null = null
) {
  await db.runAsync(
    `INSERT INTO conversations (id, user_id, title, created_at, updated_at, channel_id)
     VALUES (?, 1, ?, ?, ?, ?)`,
    id,
    title,
    NOW - 24 * H,
    NOW - 24 * H,
    channelId
  );
}

async function insertMessage(
  db: TestDb,
  conversationId: number,
  role: string,
  createdAt: number,
  meta: string | null = null
) {
  await db.runAsync(
    `INSERT INTO messages (user_id, conversation_id, role, content, meta, created_at)
     VALUES (1, ?, ?, ?, ?, ?)`,
    conversationId,
    role,
    role === 'assistant' ? 'What should we do next?' : 'Here is the answer.',
    meta,
    createdAt
  );
}

function byFingerprint(findings: MonitorFinding[]) {
  return new Map(findings.map((item) => [item.fingerprint, item]));
}

describe('monitoring local sources', () => {
  let db: TestDb;

  beforeEach(async () => {
    db = openTestDatabase();
    await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
    await seedUser(db);
  });

  afterEach(() => {
    db.close();
  });

  it('reads due and overdue tasks only from real open rows', async () => {
    await insertTask(db, 1, 'Due soon', NOW + 12 * H);
    await insertTask(db, 2, 'Overdue', NOW - H);
    await insertTask(db, 3, 'Done', NOW - H, 'done');
    await insertTask(db, 4, 'Reminder soon', NOW + 40 * H, 'open', NOW + 3 * H);
    await insertTask(db, 5, 'Too far away', NOW + 25 * H);

    const result = await scanMonitorSources({
      db,
      userId: 1,
      settings: ENABLED_SETTINGS,
      now: NOW,
    });

    expect(result.errors).toEqual([]);
    expect(result.scannedSources).toEqual(['tasks', 'agent', 'chats']);
    expect(result.findings.map((item) => item.fingerprint)).toEqual([
      'tasks:2:overdue',
      'tasks:4:due',
      'tasks:1:due',
    ]);
    expect(result.findings[0]).toMatchObject({ title: 'Overdue', deepLink: '/task/2' });
  });

  it('reads waiting and failed agent tasks but ignores plain chat turns', async () => {
    await insertAgentTask(db, 'a1', 'awaiting_approval');
    await insertAgentTask(db, 'a2', 'blocked');
    await insertAgentTask(db, 'a3', 'failed', 'turn');
    await insertAgentTask(db, 'a4', 'failed', 'turn', 'files.read');
    await insertAgentTask(db, 'a5', 'completed');

    const result = await scanMonitorSources({
      db,
      userId: 1,
      settings: ENABLED_SETTINGS,
      now: NOW,
    });
    const items = byFingerprint(result.findings);

    expect(items.has('agent:a1:approval')).toBe(true);
    expect(items.get('agent:a2:needs_input')).toMatchObject({
      title: 'Task a2',
      deepLink: '/approvals',
    });
    expect(items.has('agent:a3:failed')).toBe(false);
    expect(items.get('agent:a4:failed')).toMatchObject({
      hasTools: true,
      deepLink: '/events',
    });
    expect(items.has('agent:a5:failed')).toBe(false);
  });

  it('only reads unanswered assistant rows that explicitly expect a reply', async () => {
    await db.runAsync(
      `INSERT INTO channels (id, user_id, name, created_at)
       VALUES ('ch_1', 1, 'Work', ?)`,
      NOW
    );
    await insertConversation(db, 1, 'Project chat', 'ch_1');
    await insertConversation(db, 2, 'Answered chat');
    await insertConversation(db, 3, 'Greeting');

    await insertMessage(db, 1, 'assistant', NOW - 26 * H, '{"expectsReply":true}');
    await insertMessage(db, 2, 'assistant', NOW - 26 * H, '{"expectsReply":true}');
    await insertMessage(db, 2, 'user', NOW - 2 * H);
    await insertMessage(db, 3, 'assistant', NOW - 26 * H, '{"kind":"welcome","expectsReply":true}');

    const result = await scanMonitorSources({
      db,
      userId: 1,
      settings: ENABLED_SETTINGS,
      now: NOW,
    });
    const items = byFingerprint(result.findings);

    expect(items.size).toBe(1);
    expect(items.get('chats:1:unanswered')).toMatchObject({
      source: 'chats',
      kind: 'unanswered',
      channelId: 'ch_1',
      conversationId: 1,
      title: 'Project chat',
      deepLink: '/channels/ch_1',
    });
  });

  it('reads Orbit Calendar events locally for the next 24 hours', async () => {
    const localToday = new Date(NOW);
    const allDayStart = Date.UTC(
      localToday.getFullYear(),
      localToday.getMonth(),
      localToday.getDate()
    );

    await insertCalendarEvent(
      db,
      'all-day',
      'Launch day',
      allDayStart,
      allDayStart + 24 * H,
      true
    );
    await insertCalendarEvent(db, 'soon', 'Team standup', NOW + 2 * H, NOW + 3 * H);
    await insertCalendarEvent(db, 'far', 'Next week', NOW + 30 * H, NOW + 31 * H);
    await insertCalendarEvent(db, 'stale', 'Already over', NOW - 2 * H, NOW - H);

    const result = await scanMonitorSources({
      db,
      userId: 1,
      settings: {
        ...ENABLED_SETTINGS,
        sources: {
          tasks: false,
          agent: false,
          chats: false,
          calendar: true,
          gmail: false,
        },
      },
      now: NOW,
    });
    const items = byFingerprint(result.findings);

    expect(result.scannedSources).toEqual(['calendar']);
    expect(items.get('calendar:all-day:event')).toMatchObject({
      source: 'calendar',
      kind: 'event',
      title: 'Launch day',
    });
    expect(items.get('calendar:soon:event')).toMatchObject({
      title: 'Team standup',
      occurredAt: NOW + 2 * H,
    });
    expect(items.has('calendar:far:event')).toBe(false);
    expect(items.has('calendar:stale:event')).toBe(false);
    expect(result.statuses[0]?.source).toBe('calendar');
    expect(result.statuses[0]?.state).toBe('ready');
  });

  it('does not treat a disconnected provider as successfully scanned', async () => {
    externalMocks.scanGmailSource.mockResolvedValueOnce({
      findings: [],
      status: {
        source: 'gmail',
        state: 'disconnected',
        detail: 'Connect Gmail in Connections to monitor it.',
        checkedAt: NOW,
      },
    });

    const result = await scanMonitorSources({
      db,
      userId: 1,
      settings: {
        ...ENABLED_SETTINGS,
        sources: { ...ENABLED_SETTINGS.sources, gmail: true },
      },
      now: NOW,
    });

    expect(result.scannedSources).not.toContain('gmail');
    expect(result.findings).toEqual([]);
    expect(result.statuses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'gmail', state: 'disconnected' }),
      ])
    );
  });

  it('does not resolve existing items after a partial provider read', async () => {
    externalMocks.scanGmailSource.mockResolvedValueOnce({
      findings: [],
      complete: false,
      status: {
        source: 'gmail',
        state: 'ready',
        detail: 'Connected; some messages could not be checked.',
        checkedAt: NOW,
      },
    });

    const result = await scanMonitorSources({
      db,
      userId: 1,
      settings: {
        ...ENABLED_SETTINGS,
        sources: { ...ENABLED_SETTINGS.sources, gmail: true },
      },
      now: NOW,
    });

    expect(result.statuses).toEqual(
      expect.arrayContaining([expect.objectContaining({ source: 'gmail', state: 'ready' })])
    );
    expect(result.scannedSources).not.toContain('gmail');
  });

  it('skips disabled sources without touching them', async () => {
    await insertTask(db, 1, 'Due soon', NOW + H);

    const result = await scanMonitorSources({
      db,
      userId: 1,
      settings: { ...DEFAULT_MONITOR_SETTINGS, sources: { tasks: false, agent: false, chats: false, calendar: false, gmail: false } },
      now: NOW,
    });

    expect(result).toEqual({ findings: [], scannedSources: [], statuses: [], errors: [] });
  });
});
