import type { SQLiteDatabase } from 'expo-sqlite';

import type { AgentTaskKind, AgentTaskStatus } from '@/engine/agent-runtime/types';
import { searchCalendarEvents } from '@/engine/calendar/calendar';
import { isUserVisibleTask } from '@/engine/tasks/task-workspace';
import { findingFingerprint, findingPriority } from '@/engine/monitoring/rules';
import type {
  MonitorFinding,
  MonitorSettings,
  MonitorSource,
  MonitorSourceState,
  MonitorSourceStatus,
} from '@/engine/monitoring/types';

const DAY_MS = 24 * 60 * 60 * 1000;

type DueTaskRow = {
  id: number;
  title: string;
  attention_at: number;
};

type AgentTaskRow = {
  id: string;
  title: string;
  status: string;
  kind: string;
  updated_at: number;
  conversation_id: number | null;
  has_tools: number;
  has_attempts: number;
};

type ChatRow = {
  conversation_id: number;
  title: string;
  channel_id: string | null;
  message_id: number;
  created_at: number;
};

export type SourceScan = {
  findings: MonitorFinding[];
  status: MonitorSourceStatus;
  /**
   * False when the provider returned an incomplete result. The caller must not
   * resolve previously known items for this source in that case.
   */
  complete?: boolean;
};

export type ScanResult = {
  findings: MonitorFinding[];
  scannedSources: MonitorSource[];
  statuses: MonitorSourceStatus[];
  errors: string[];
};

export const MONITOR_SOURCES: readonly MonitorSource[] = [
  'tasks',
  'agent',
  'chats',
  'calendar',
  'gmail',
];

function safeMessage(error: unknown): string {
  const message =
    error instanceof Error && error.message.trim() ? error.message.trim() : 'Source scan failed.';
  return message.length > 240 ? `${message.slice(0, 240)}…` : message;
}

function ready(source: MonitorSource, now: number, detail: string): MonitorSourceStatus {
  return { source, state: 'ready', detail, checkedAt: now };
}

function failed(
  source: MonitorSource,
  now: number,
  state: MonitorSourceState,
  detail: string
): MonitorSourceStatus {
  return { source, state, detail, checkedAt: now };
}

async function scanTasks(
  db: SQLiteDatabase,
  userId: number,
  now: number
): Promise<MonitorFinding[]> {
  const rows = await db.getAllAsync<DueTaskRow>(
    `SELECT id, title, COALESCE(remind_at, due_at) AS attention_at
     FROM tasks
     WHERE user_id = ? AND status = 'open'
       AND COALESCE(remind_at, due_at) IS NOT NULL
       AND COALESCE(remind_at, due_at) <= ?
     ORDER BY attention_at ASC, id ASC`,
    userId,
    now + DAY_MS
  );

  return rows.map((row) => {
    const kind = row.attention_at < now ? 'overdue' : 'due';
    return {
      fingerprint: findingFingerprint('tasks', String(row.id), kind),
      source: 'tasks' as const,
      kind,
      itemId: String(row.id),
      title: row.title,
      occurredAt: row.attention_at,
      priority: kind === 'overdue' ? 100 : 65,
      deepLink: `/task/${row.id}`,
    };
  });
}

async function scanAgentTasks(
  db: SQLiteDatabase,
  userId: number,
  now: number
): Promise<MonitorFinding[]> {
  const rows = await db.getAllAsync<AgentTaskRow>(
    `SELECT t.id, t.title, t.status, t.kind, t.updated_at, t.conversation_id,
            EXISTS (
              SELECT 1 FROM agent_task_attempts a
              WHERE a.task_id = t.id AND a.tool_name IS NOT NULL AND a.tool_name <> ''
            ) AS has_tools,
            EXISTS (
              SELECT 1 FROM agent_task_attempts a WHERE a.task_id = t.id
            ) AS has_attempts
     FROM agent_tasks t
     WHERE t.user_id = ? AND t.status IN (
       'awaiting_approval', 'awaiting_tool', 'blocked', 'needs_review', 'failed'
     )
     ORDER BY t.updated_at ASC, t.id ASC`,
    userId
  );

  const findings: MonitorFinding[] = [];

  for (const row of rows) {
    if (
      !isUserVisibleTask(
        {
          kind: row.kind as AgentTaskKind,
          status: row.status as AgentTaskStatus,
        },
        { hasAttempts: row.has_attempts === 1 }
      )
    ) {
      continue;
    }

    const kind =
      row.status === 'failed'
        ? 'failed'
        : row.status === 'blocked'
          ? 'needs_input'
          : 'approval';

    findings.push({
      fingerprint: findingFingerprint('agent', row.id, kind),
      source: 'agent',
      kind,
      itemId: row.id,
      title: row.title || 'Agent task',
      occurredAt: row.updated_at || now,
      hasTools: row.has_tools === 1,
      conversationId: row.conversation_id,
      deepLink: kind === 'failed' ? '/events' : '/approvals',
    });
  }

  return findings;
}

/**
 * Only a last assistant row explicitly marked `expectsReply` counts. Plain
 * chat turns, welcome/brief/alert rows and replied threads are ignored.
 */
async function scanChats(db: SQLiteDatabase, userId: number): Promise<MonitorFinding[]> {
  const rows = await db.getAllAsync<ChatRow>(
    `SELECT c.id AS conversation_id, c.title, c.channel_id,
            m.id AS message_id, m.created_at
     FROM messages m
     JOIN conversations c ON c.id = m.conversation_id
     WHERE m.user_id = ? AND m.role = 'assistant'
       AND json_valid(m.meta) = 1
       AND COALESCE(json_extract(m.meta, '$.expectsReply'), 0) = 1
       AND COALESCE(json_extract(m.meta, '$.kind'), '') NOT IN ('welcome', 'brief', 'alert')
       AND NOT EXISTS (
         SELECT 1 FROM messages later
         WHERE later.conversation_id = m.conversation_id AND later.id > m.id
       )
       AND NOT EXISTS (
         SELECT 1 FROM messages reply
         WHERE reply.conversation_id = m.conversation_id
           AND reply.role = 'user' AND reply.id > m.id
       )
     ORDER BY m.created_at ASC`,
    userId
  );

  return rows.map((row) => ({
    fingerprint: findingFingerprint('chats', String(row.message_id), 'unanswered'),
    source: 'chats' as const,
    kind: 'unanswered' as const,
    itemId: String(row.message_id),
    title: row.title || 'Chat',
    occurredAt: row.created_at,
    channelId: row.channel_id,
    conversationId: row.conversation_id,
    deepLink: row.channel_id
      ? `/channels/${encodeURIComponent(row.channel_id)}`
      : `/conversations?c=${row.conversation_id}`,
  }));
}

/**
 * Orbit Calendar is local, so its scan never touches the network or the OAuth
 * stack. The same “event starts soon” finding rule is used for the next 24h.
 */
async function scanCalendar(
  db: SQLiteDatabase,
  userId: number,
  now: number
): Promise<MonitorFinding[]> {
  const result = await searchCalendarEvents(db, userId, {
    from: now - 30 * 60 * 1000,
    to: now + DAY_MS,
    limit: 50,
  });

  return result.events.map((event) => ({
    fingerprint: findingFingerprint('calendar', event.id, 'event'),
    source: 'calendar' as const,
    kind: 'event' as const,
    itemId: event.id,
    title: event.title,
    detail: event.location ?? undefined,
    sourceRef: event.id,
    occurredAt: event.startAt,
  }));
}

/**
 * Remote scanners are loaded lazily so the local-only path never imports the
 * OAuth/network stack, and so a source that is off performs no work at all.
 */
async function scanRemoteSource(
  userId: number,
  now: number
): Promise<SourceScan> {
  const remote = await import('@/engine/monitoring/external-sources');
  return remote.scanGmailSource(userId, now);
}

function localSourceScan(
  source: MonitorSource,
  findings: MonitorFinding[],
  now: number
): SourceScan {
  const count = findings.length;
  return {
    findings: findings.map((finding) => ({
      ...finding,
      priority: finding.priority ?? findingPriority(finding, now),
    })),
    status: ready(
      source,
      now,
      count === 0 ? 'Checked; nothing needs attention.' : `Checked ${count} local item${count === 1 ? '' : 's'}.`
    ),
  };
}

/**
 * Read-only scan. A failing source is reported but never aborts the others or
 * the app; the caller records the error and the per-source status.
 */
export async function scanMonitorSources(input: {
  db: SQLiteDatabase;
  userId: number;
  settings: MonitorSettings;
  now: number;
}): Promise<ScanResult> {
  const { db, userId, settings, now } = input;
  const findings: MonitorFinding[] = [];
  const scannedSources: MonitorSource[] = [];
  const statuses: MonitorSourceStatus[] = [];
  const errors: string[] = [];

  const localScanners: Record<'tasks' | 'agent' | 'chats' | 'calendar', () => Promise<MonitorFinding[]>> = {
    tasks: () => scanTasks(db, userId, now),
    agent: () => scanAgentTasks(db, userId, now),
    chats: () => scanChats(db, userId),
    calendar: () => scanCalendar(db, userId, now),
  };

  for (const source of MONITOR_SOURCES) {
    if (!settings.enabled || !settings.sources[source]) continue;

    try {
      if (source === 'gmail') {
        const result = await scanRemoteSource(userId, now);
        findings.push(...result.findings);
        statuses.push(result.status);
        // A disconnected, failed or incomplete provider was not fully read.
        // Keeping it out of scannedSources stops the sync from resolving
        // existing items that simply were not returned this run.
        if (result.status.state === 'ready' && result.complete !== false) {
          scannedSources.push(source);
        }
      } else {
        const result = localSourceScan(source, await localScanners[source](), now);
        findings.push(...result.findings);
        statuses.push(result.status);
        scannedSources.push(source);
      }
    } catch (error) {
      const detail = safeMessage(error);
      errors.push(`${source}: ${detail}`);
      statuses.push(failed(source, now, 'error', detail));
    }
  }

  return { findings, scannedSources, statuses, errors };
}
