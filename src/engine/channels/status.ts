import type { SQLiteDatabase } from 'expo-sqlite';

import type { AgentTaskKind, AgentTaskStatus } from '@/engine/agent-runtime/types';
import { isUserVisibleTask } from '@/engine/tasks/task-workspace';

import { getChannelStore } from '@/engine/channels/store';
import { buildChannelDigest, type ChannelDigestFacts } from '@/engine/channels/digest';
import type { Channel, ChannelStatus } from '@/engine/channels/types';

/** Hard caps for one overview answer. */
export const STATUS_OVERVIEW_MAX_CHANNELS = 12;
export const STATUS_OVERVIEW_CHANNEL_LINE_MAX = 160;
export const STATUS_OVERVIEW_DUE_LIMIT = 5;
export const STATUS_OVERVIEW_SCHEDULED_LIMIT = 5;

export type StatusOverviewScope =
  | { kind: 'all' }
  | { kind: 'agent'; agentId: string }
  | { kind: 'channel'; channelId: string };

export type StatusOverviewChannel = {
  channelId: string;
  name: string;
  purpose: string | null;
  ownerAgentId: string | null;
  pluginId: string | null;
  summary: string;
  openItems: number;
  pendingApprovals: number;
  awaitingReply: number;
  unread: number;
  lastActivityAt: number | null;
  deepLink: string;
};

export type StatusDueItem = {
  title: string;
  at: number;
  allDay: boolean;
  source: 'task' | 'calendar';
};

export type StatusScheduledItem = {
  title: string;
  nextRunAt: number;
  status: string;
};

export type StatusOverview = {
  scope: StatusOverviewScope;
  channels: StatusOverviewChannel[];
  /** Scope `all` only; agent/channel scopes always leave these empty. */
  dueToday: StatusDueItem[];
  dueTomorrow: StatusDueItem[];
  dueTodayTotal: number;
  dueTomorrowTotal: number;
  /** Scope `all` only, from unlinked scheduled agent tasks due within 24 h. */
  scheduled: StatusScheduledItem[];
  scheduledTotal: number;
  generatedAt: number;
};

/** Compact chip payload persisted on the answer message. */
export type StatusOverviewChips = {
  channels: { channelId: string; name: string; deepLink: string }[];
};

export function channelDeepLink(channelId: string): string {
  return `/channels/${encodeURIComponent(channelId)}`;
}

const CLOSED_TASK_STATUSES = ['completed', 'failed', 'cancelled', 'unknown'] as const;

function dayStart(timestamp: number): Date {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatTime(at: number): string {
  const date = new Date(at);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatWhen(at: number, now: number): string {
  const start = dayStart(now).getTime();
  const tomorrow = dayStart(now);
  tomorrow.setDate(tomorrow.getDate() + 1);

  if (at >= start && at < tomorrow.getTime()) {
    return `today ${formatTime(at)}`;
  }

  const dayAfter = new Date(tomorrow);
  dayAfter.setDate(dayAfter.getDate() + 1);

  if (at >= tomorrow.getTime() && at < dayAfter.getTime()) {
    return `tomorrow ${formatTime(at)}`;
  }

  const date = new Date(at);
  return `${date.getMonth() + 1}/${date.getDate()} ${formatTime(at)}`;
}

function truncateLine(line: string): string {
  return line.length > STATUS_OVERVIEW_CHANNEL_LINE_MAX
    ? `${line.slice(0, STATUS_OVERVIEW_CHANNEL_LINE_MAX - 1)}…`
    : line;
}

function toOverviewChannel(channel: Channel, digest: ChannelStatus): StatusOverviewChannel {
  return {
    channelId: channel.id,
    name: channel.name,
    purpose: channel.purpose,
    ownerAgentId: channel.ownerAgentId,
    pluginId: channel.pluginId,
    summary: digest.summary,
    openItems: digest.openItems,
    pendingApprovals: digest.pendingApprovals,
    awaitingReply: digest.awaitingReply,
    unread: digest.unread,
    lastActivityAt: digest.lastActivityAt,
    deepLink: channelDeepLink(channel.id),
  };
}

/**
 * Deterministic status overview from stored channel digests plus, for scope
 * `all` only, legacy tasks due today/tomorrow, calendar events and unlinked
 * scheduled agent tasks. Due/scheduled facts cannot be attributed to a
 * channel or agent, so agent and channel scopes never include them.
 */
export async function buildStatusOverview(
  db: SQLiteDatabase,
  userId: number,
  scope: StatusOverviewScope,
  now: number = Date.now()
): Promise<StatusOverview> {
  const store = getChannelStore(db);
  let channels: Channel[] = [];

  if (scope.kind === 'channel') {
    const channel = await store.getChannel(userId, scope.channelId);
    channels = channel && channel.archivedAt === null ? [channel] : [];
  } else if (scope.kind === 'agent') {
    const all = await store.listChannels(userId);
    channels = all.filter((channel) =>
      scope.agentId === 'master'
        ? channel.ownerAgentId === null
        : channel.ownerAgentId === scope.agentId
    );
  } else {
    channels = await store.listChannels(userId);
  }

  channels = channels.slice(0, STATUS_OVERVIEW_MAX_CHANNELS);

  const overviewChannels: StatusOverviewChannel[] = [];

  for (const channel of channels) {
    let digest: ChannelStatus | null = null;

    try {
      digest = await store.refreshChannelDigest(userId, channel.id, now);
    } catch {
      digest = await store.getChannelDigest(userId, channel.id);
    }

    overviewChannels.push(
      toOverviewChannel(
        channel,
        digest ??
          ({
            channelId: channel.id,
            userId,
            updatedAt: now,
            ...buildChannelDigest({
              openTasks: 0,
              pendingApprovals: 0,
              awaitingReply: 0,
              unread: 0,
              lastActivityAt: null,
            } satisfies ChannelDigestFacts),
          } satisfies ChannelStatus)
      )
    );
  }

  const empty: StatusOverview = {
    scope,
    channels: overviewChannels,
    dueToday: [],
    dueTomorrow: [],
    dueTodayTotal: 0,
    dueTomorrowTotal: 0,
    scheduled: [],
    scheduledTotal: 0,
    generatedAt: now,
  };

  if (scope.kind !== 'all') {
    return empty;
  }

  const startOfToday = dayStart(now).getTime();
  const startOfTomorrow = dayStart(now + 24 * 60 * 60 * 1000).getTime();
  const startOfDayAfter = dayStart(now + 48 * 60 * 60 * 1000).getTime();

  const dueItems: StatusDueItem[] = [];

  const taskRows = await db.getAllAsync<{ title: string; due_at: number }>(
    `SELECT title, due_at FROM tasks
     WHERE user_id = ? AND status = 'open' AND due_at IS NOT NULL
       AND due_at >= ? AND due_at < ?
     ORDER BY due_at ASC`,
    userId,
    startOfToday,
    startOfDayAfter
  );
  for (const row of taskRows) {
    dueItems.push({ title: row.title, at: row.due_at, allDay: false, source: 'task' });
  }

  const eventRows = await db.getAllAsync<{ title: string; start_at: number; all_day: number }>(
    `SELECT title, start_at, all_day FROM calendar_events
     WHERE user_id = ? AND start_at < ? AND end_at >= ?
     ORDER BY start_at ASC`,
    userId,
    startOfDayAfter,
    startOfToday
  );
  for (const row of eventRows) {
    dueItems.push({
      title: row.title,
      at: row.start_at,
      allDay: row.all_day === 1,
      source: 'calendar',
    });
  }

  dueItems.sort((a, b) => a.at - b.at);

  const dueTodayAll = dueItems.filter((item) => item.at < startOfTomorrow);
  const dueTomorrowAll = dueItems.filter((item) => item.at >= startOfTomorrow);

  const scheduledRows = await db.getAllAsync<{
    title: string;
    next_run_at: number;
    status: string;
    kind: string;
    attempts: number;
  }>(
    `SELECT title, next_run_at, status, kind, attempts FROM agent_tasks
     WHERE user_id = ? AND conversation_id IS NULL AND next_run_at IS NOT NULL
       AND next_run_at <= ?
       AND status NOT IN (${CLOSED_TASK_STATUSES.map(() => '?').join(', ')})
     ORDER BY next_run_at ASC`,
    userId,
    now + 24 * 60 * 60 * 1000,
    ...CLOSED_TASK_STATUSES
  );
  const scheduledAll = scheduledRows
    .filter((row) =>
      isUserVisibleTask(
        { kind: row.kind as AgentTaskKind, status: row.status as AgentTaskStatus },
        { hasAttempts: row.attempts > 0 }
      )
    )
    .map((row) => ({
      title: row.title,
      nextRunAt: row.next_run_at,
      status: row.status,
    }));

  return {
    ...empty,
    dueToday: dueTodayAll.slice(0, STATUS_OVERVIEW_DUE_LIMIT),
    dueTomorrow: dueTomorrowAll.slice(0, STATUS_OVERVIEW_DUE_LIMIT),
    dueTodayTotal: dueTodayAll.length,
    dueTomorrowTotal: dueTomorrowAll.length,
    scheduled: scheduledAll.slice(0, STATUS_OVERVIEW_SCHEDULED_LIMIT),
    scheduledTotal: scheduledAll.length,
  };
}

/** Deterministic template rendering of an overview; no model involved. */
export function formatStatusOverview(overview: StatusOverview): string {
  const lines: string[] = [];

  if (overview.channels.length === 0) {
    lines.push(
      overview.scope.kind === 'agent'
        ? 'No channels for this agent yet.'
        : overview.scope.kind === 'channel'
          ? 'This channel is no longer available.'
          : 'No channels yet.'
    );
  } else {
    for (const channel of overview.channels) {
      const purpose = channel.purpose ? ` (${channel.purpose})` : '';
      lines.push(
        truncateLine(`#${channel.name}${purpose} — ${channel.summary}`)
      );
    }
  }

  const dueSection = (label: string, items: StatusDueItem[], total: number) => {
    if (total === 0) {
      return;
    }

    lines.push('', `${label}:`);

    for (const item of items) {
      lines.push(`- ${item.title} (${formatTime(item.at)})`);
    }

    if (total > items.length) {
      lines.push(`- +${total - items.length} more`);
    }
  };

  dueSection('Due today', overview.dueToday, overview.dueTodayTotal);
  dueSection('Due tomorrow', overview.dueTomorrow, overview.dueTomorrowTotal);

  if (overview.scheduledTotal > 0) {
    lines.push('', 'Scheduled:');

    for (const item of overview.scheduled) {
      lines.push(`- ${item.title} (${formatWhen(item.nextRunAt, overview.generatedAt)})`);
    }

    if (overview.scheduledTotal > overview.scheduled.length) {
      lines.push(`- +${overview.scheduledTotal - overview.scheduled.length} more`);
    }
  }

  return lines.join('\n');
}

export function statusOverviewChips(overview: StatusOverview): StatusOverviewChips {
  return {
    channels: overview.channels.slice(0, STATUS_OVERVIEW_MAX_CHANNELS).map((channel) => ({
      channelId: channel.channelId,
      name: channel.name,
      deepLink: channel.deepLink,
    })),
  };
}

/** Extracts chips from a successful `channels_status` tool result payload. */
export function statusOverviewChipsFromContent(
  content: string
): StatusOverviewChips | null {
  try {
    const parsed = JSON.parse(content) as {
      overview?: { channels?: unknown };
    };
    const channels = parsed.overview?.channels;

    if (!Array.isArray(channels)) {
      return null;
    }

    const chips = channels
      .slice(0, STATUS_OVERVIEW_MAX_CHANNELS)
      .flatMap((entry) => {
        if (!entry || typeof entry !== 'object') {
          return [];
        }

        const candidate = entry as {
          channelId?: unknown;
          name?: unknown;
          deepLink?: unknown;
        };

        return typeof candidate.channelId === 'string' &&
          typeof candidate.name === 'string' &&
          typeof candidate.deepLink === 'string' &&
          candidate.deepLink.startsWith('/channels/')
          ? [
              {
                channelId: candidate.channelId,
                name: candidate.name,
                deepLink: candidate.deepLink,
              },
            ]
          : [];
      });

    return chips.length > 0 ? { channels: chips } : null;
  } catch {
    return null;
  }
}

export function parseStatusScopeArg(args: {
  scope?: unknown;
  agentId?: unknown;
  channelId?: unknown;
}): StatusOverviewScope | null {
  const scope = typeof args.scope === 'string' ? args.scope.trim() : '';

  if (scope === 'all') {
    return { kind: 'all' };
  }

  if (scope === 'agent') {
    return typeof args.agentId === 'string' && args.agentId.trim()
      ? { kind: 'agent', agentId: args.agentId.trim() }
      : null;
  }

  if (scope === 'channel') {
    return typeof args.channelId === 'string' && args.channelId.trim()
      ? { kind: 'channel', channelId: args.channelId.trim() }
      : null;
  }

  if (scope.startsWith('channel:')) {
    const channelId = scope.slice('channel:'.length).trim();
    return channelId ? { kind: 'channel', channelId } : null;
  }

  if (scope) {
    // Bare agent id (`research`, `master`, …).
    return { kind: 'agent', agentId: scope };
  }

  if (typeof args.channelId === 'string' && args.channelId.trim()) {
    return { kind: 'channel', channelId: args.channelId.trim() };
  }

  if (typeof args.agentId === 'string' && args.agentId.trim()) {
    return { kind: 'agent', agentId: args.agentId.trim() };
  }

  return null;
}

/**
 * Derives the scope for a turn with no explicit scope: the bound channel
 * wins, then the asking specialist's own channels, then everything (Master).
 */
export async function deriveStatusScope(
  db: SQLiteDatabase,
  userId: number,
  input: { agentId?: string | null; conversationId?: number | null }
): Promise<StatusOverviewScope> {
  if (input.conversationId) {
    const channelId = await getChannelStore(db).findChannelIdByConversationId(
      userId,
      input.conversationId
    );

    if (channelId) {
      return { kind: 'channel', channelId };
    }
  }

  if (input.agentId && input.agentId !== 'master') {
    return { kind: 'agent', agentId: input.agentId };
  }

  return { kind: 'all' };
}
