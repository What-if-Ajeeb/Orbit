import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';
import type { AgentTaskKind, AgentTaskStatus } from '@/engine/agent-runtime/types';
import { isUserVisibleTask } from '@/engine/tasks/task-workspace';

import {
  CHANNEL_DIGEST_STALE_MS,
  buildChannelDigest,
  type ChannelDigestFacts,
} from '@/engine/channels/digest';
import {
  ChannelError,
  MAX_CHANNELS,
  MAX_SETS,
  RESERVED_CHANNEL_SET_NAME,
  fitChannelName,
  isReservedSetName,
  isValidChannelName,
  isValidSetName,
  normalizeChannelIcon,
  normalizeChannelName,
  normalizeChannelOnlyBoundPluginTools,
  normalizeChannelOwnerAgentId,
  normalizeChannelPluginId,
  normalizeChannelPurpose,
  normalizeSetName,
  type Channel,
  type ChannelConversation,
  type ChannelInput,
  type ChannelSet,
  type ChannelSetInput,
  type ChannelStatus,
  type ChannelUpdateInput,
} from '@/engine/channels/types';

type ChannelRow = {
  id: string;
  user_id: number;
  name: string;
  icon: string | null;
  purpose: string | null;
  plugin_id: string | null;
  set_id: string | null;
  owner_agent_id: string | null;
  only_bound_plugin_tools: number;
  position: number;
  muted: number;
  last_read_at: number | null;
  archived_at: number | null;
  created_at: number;
  conversation_id: number | null;
  unread: number;
};

type ChannelSetRow = {
  id: string;
  user_id: number;
  name: string;
  icon: string | null;
  position: number;
  created_at: number;
  archived_at: number | null;
};

type CountRow = { count: number };
type PositionRow = { next_position: number };
type ConversationRow = { id: number };

type ChannelStatusRow = {
  channel_id: string;
  user_id: number;
  summary: string;
  open_items: number;
  pending_approvals: number;
  awaiting_reply: number;
  unread: number;
  last_activity_at: number | null;
  updated_at: number;
  source: string;
};

const CHANNEL_STATUS_COLUMNS = `
  channel_id, user_id, summary, open_items, pending_approvals,
  awaiting_reply, unread, last_activity_at, updated_at, source
`;

/** Closed agent-task states never count as open digest items. */
const CLOSED_TASK_STATUSES = ['completed', 'failed', 'cancelled', 'unknown'] as const;

const CHANNEL_SELECT = `
  SELECT c.id, c.user_id, c.name, c.icon, c.purpose, c.plugin_id, c.set_id,
         c.owner_agent_id, c.only_bound_plugin_tools, c.position, c.muted,
         c.last_read_at, c.archived_at, c.created_at,
         conv.id AS conversation_id,
         CASE
           WHEN c.muted = 1 THEN 0
           ELSE (
             EXISTS (
               SELECT 1 FROM messages m
               WHERE m.conversation_id = conv.id
                 AND m.role = 'assistant'
                 AND m.created_at > COALESCE(c.last_read_at, 0)
                 AND COALESCE(
                   CASE WHEN json_valid(m.meta) THEN json_extract(m.meta, '$.kind') END,
                   ''
                 ) <> 'welcome'
             )
             OR EXISTS (
               SELECT 1 FROM agent_tasks t
               WHERE t.conversation_id = conv.id
                 AND t.status IN ('awaiting_approval', 'awaiting_tool', 'needs_review')
                 AND t.updated_at > COALESCE(c.last_read_at, 0)
             )
             OR EXISTS (
               SELECT 1 FROM permission_requests p
               WHERE p.conversation_id = conv.id
                 AND p.status = 'pending'
                 AND p.created_at > COALESCE(c.last_read_at, 0)
             )
           )
         END AS unread
  FROM channels c
  LEFT JOIN conversations conv ON conv.channel_id = c.id
`;

function toChannel(row: ChannelRow): Channel {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    icon: normalizeChannelIcon(row.icon),
    purpose: normalizeChannelPurpose(row.purpose),
    pluginId: row.plugin_id,
    setId: row.set_id,
    ownerAgentId: normalizeChannelOwnerAgentId(row.owner_agent_id),
    onlyBoundPluginTools: normalizeChannelOnlyBoundPluginTools(row.only_bound_plugin_tools),
    position: row.position,
    muted: row.muted === 1,
    lastReadAt: row.last_read_at,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    conversationId: row.conversation_id,
    unread: row.unread === 1,
  };
}

function toChannelStatus(row: ChannelStatusRow): ChannelStatus {
  return {
    channelId: row.channel_id,
    userId: row.user_id,
    summary: row.summary,
    openItems: row.open_items,
    pendingApprovals: row.pending_approvals,
    awaitingReply: row.awaiting_reply,
    unread: row.unread,
    lastActivityAt: row.last_activity_at,
    updatedAt: row.updated_at,
    source: row.source === 'ai' ? 'ai' : 'system',
  };
}

function toChannelSet(row: ChannelSetRow): ChannelSet {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    icon: normalizeChannelIcon(row.icon),
    position: row.position,
    createdAt: row.created_at,
    archivedAt: row.archived_at,
  };
}

/** Local-only IDs. Channels are namespaced by user through the table, not the id. */
function createChannelId(): string {
  const random = Math.random().toString(36).slice(2, 8);

  return `ch_${Date.now().toString(36)}_${random}`;
}

/** Sets use their own prefix so an id can never be mistaken for a channel. */
function createChannelSetId(): string {
  const random = Math.random().toString(36).slice(2, 8);

  return `cs_${Date.now().toString(36)}_${random}`;
}

function assertValidName(name: string): void {
  if (!isValidChannelName(name)) {
    throw new ChannelError(
      'invalid-name',
      'Channel names must be between 1 and 40 characters.'
    );
  }
}

function assertValidSetName(name: string): void {
  if (!isValidSetName(name)) {
    throw new ChannelError(
      'invalid-name',
      'Set names must be between 1 and 40 characters.'
    );
  }

  if (isReservedSetName(name)) {
    throw new ChannelError(
      'reserved-name',
      `“${RESERVED_CHANNEL_SET_NAME}” is reserved for the all-channels view.`
    );
  }
}

async function assertSetNameAvailable(
  db: SQLiteDatabase,
  userId: number,
  name: string,
  excludeId?: string
): Promise<void> {
  const duplicate = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM channel_sets
     WHERE user_id = ? AND name = ? COLLATE NOCASE
       AND (? IS NULL OR id <> ?)
     LIMIT 1`,
    userId,
    name,
    excludeId ?? null,
    excludeId ?? null
  );

  if (duplicate) {
    throw new ChannelError('name-taken', `A set named “${name}” already exists.`);
  }
}

async function uniqueChannelName(
  db: SQLiteDatabase,
  userId: number,
  base: string,
  excludeId?: string
): Promise<string> {
  const normalized = fitChannelName(base) || 'Channel';
  let candidate = normalized;
  let suffix = 2;

  while (true) {
    const row = await db.getFirstAsync<{ id: string }>(
      `SELECT id FROM channels
       WHERE user_id = ? AND name = ? COLLATE NOCASE
         AND (? IS NULL OR id <> ?)
       LIMIT 1`,
      userId,
      candidate,
      excludeId ?? null,
      excludeId ?? null
    );

    if (!row) {
      return candidate;
    }

    const ending = ` (${suffix})`;
    candidate = `${fitChannelName(normalized).slice(0, 40 - ending.length).trim()}${ending}`;
    suffix += 1;
  }
}

export class SqliteChannelStore {
  /** Coalesces concurrent digest refreshes for the same channel. */
  private readonly digestRefreshInFlight = new Map<
    string,
    Promise<ChannelStatus | null>
  >();

  constructor(private readonly db: SQLiteDatabase) {}

  private async readChannel(
    userId: number,
    channelId: string
  ): Promise<Channel | null> {
    const row = await this.db.getFirstAsync<ChannelRow>(
      `${CHANNEL_SELECT} WHERE c.id = ? AND c.user_id = ?`,
      channelId,
      userId
    );

    return row ? toChannel(row) : null;
  }

  async listChannels(
    userId: number,
    options: { includeArchived?: boolean } = {}
  ): Promise<Channel[]> {
    const rows = await this.db.getAllAsync<ChannelRow>(
      `${CHANNEL_SELECT}
       WHERE c.user_id = ? ${options.includeArchived ? '' : 'AND c.archived_at IS NULL'}
       ORDER BY c.position ASC, c.created_at ASC`,
      userId
    );

    return rows.map(toChannel);
  }

  async getChannel(userId: number, channelId: string): Promise<Channel | null> {
    return this.readChannel(userId, channelId);
  }

  /** The active channel that owns a conversation, if any. */
  async findChannelIdByConversationId(
    userId: number,
    conversationId: number
  ): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ id: string }>(
      `SELECT c.id FROM channels c
       INNER JOIN conversations conv ON conv.channel_id = c.id
       WHERE conv.id = ? AND c.user_id = ? AND c.archived_at IS NULL
       LIMIT 1`,
      conversationId,
      userId
    );

    return row?.id ?? null;
  }

  /** Stored digest row for a channel, or null until the first refresh. */
  async getChannelDigest(
    userId: number,
    channelId: string
  ): Promise<ChannelStatus | null> {
    const row = await this.db.getFirstAsync<ChannelStatusRow>(
      `SELECT ${CHANNEL_STATUS_COLUMNS} FROM channel_status
       WHERE channel_id = ? AND user_id = ?`,
      channelId,
      userId
    );

    return row ? toChannelStatus(row) : null;
  }

  /**
   * Recomputes one channel's digest from real facts and upserts the row.
   * Concurrent calls for the same channel coalesce onto one refresh.
   * Returns null for missing or archived channels.
   */
  refreshChannelDigest(
    userId: number,
    channelId: string,
    now: number = Date.now()
  ): Promise<ChannelStatus | null> {
    const key = `${userId}:${channelId}`;
    const inFlight = this.digestRefreshInFlight.get(key);

    if (inFlight) {
      return inFlight;
    }

    const promise = this.refreshChannelDigestNow(userId, channelId, now).finally(() => {
      this.digestRefreshInFlight.delete(key);
    });
    this.digestRefreshInFlight.set(key, promise);
    return promise;
  }

  private async refreshChannelDigestNow(
    userId: number,
    channelId: string,
    now: number
  ): Promise<ChannelStatus | null> {
    const channel = await this.readChannel(userId, channelId);

    if (!channel || channel.archivedAt !== null) {
      return null;
    }

    const facts = await this.loadChannelDigestFacts(channel);
    const built = buildChannelDigest(facts);

    await runInTransaction(this.db, async () => {
      await this.db.runAsync(
        `INSERT INTO channel_status
           (channel_id, user_id, summary, open_items, pending_approvals,
            awaiting_reply, unread, last_activity_at, updated_at, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(channel_id) DO UPDATE SET
           user_id = excluded.user_id,
           summary = excluded.summary,
           open_items = excluded.open_items,
           pending_approvals = excluded.pending_approvals,
           awaiting_reply = excluded.awaiting_reply,
           unread = excluded.unread,
           last_activity_at = excluded.last_activity_at,
           updated_at = excluded.updated_at,
           source = excluded.source`,
        channelId,
        userId,
        built.summary,
        built.openItems,
        built.pendingApprovals,
        built.awaitingReply,
        built.unread,
        built.lastActivityAt,
        now,
        built.source
      );
    });

    return {
      channelId,
      userId,
      updatedAt: now,
      ...built,
    };
  }

  /**
   * Cheap startup pass: refreshes channels whose digest row is missing or
   * older than the stale window. Returns how many rows were refreshed.
   */
  async refreshStaleChannelDigests(
    userId: number,
    now: number = Date.now()
  ): Promise<number> {
    const channels = await this.listChannels(userId);
    let refreshed = 0;

    for (const channel of channels) {
      const existing = await this.getChannelDigest(userId, channel.id);

      if (!existing || now - existing.updatedAt >= CHANNEL_DIGEST_STALE_MS) {
        const status = await this.refreshChannelDigest(userId, channel.id, now);

        if (status) {
          refreshed += 1;
        }
      }
    }

    return refreshed;
  }

  /**
   * Replaces the summary of an existing digest row with an AI rewrite,
   * keeping the system-verified counts. Returns null when no row exists
   * yet (callers refresh first). Rate limiting lives in the AI service.
   */
  async recordAiChannelDigest(
    userId: number,
    channelId: string,
    summary: string,
    now: number = Date.now()
  ): Promise<ChannelStatus | null> {
    const clean = summary.replace(/\s+/g, ' ').trim().slice(0, 300);

    if (!clean) {
      return null;
    }

    return runInTransaction(this.db, async () => {
      const existing = await this.db.getFirstAsync<ChannelStatusRow>(
        `SELECT ${CHANNEL_STATUS_COLUMNS} FROM channel_status
         WHERE channel_id = ? AND user_id = ?`,
        channelId,
        userId
      );

      if (!existing) {
        return null;
      }

      await this.db.runAsync(
        `UPDATE channel_status SET summary = ?, source = 'ai', updated_at = ?
         WHERE channel_id = ? AND user_id = ?`,
        clean,
        now,
        channelId,
        userId
      );

      return {
        ...toChannelStatus(existing),
        summary: clean,
        source: 'ai' as const,
        updatedAt: now,
      };
    });
  }

  private async loadChannelDigestFacts(channel: Channel): Promise<ChannelDigestFacts> {
    const conversationId = channel.conversationId;

    if (conversationId === null) {
      return {
        openTasks: 0,
        pendingApprovals: 0,
        awaitingReply: 0,
        unread: 0,
        lastActivityAt: null,
      };
    }

    const userId = channel.userId;

    const taskRows = await this.db.getAllAsync<{
      kind: string;
      status: string;
      attempts: number;
    }>(
      `SELECT kind, status, attempts FROM agent_tasks
       WHERE user_id = ? AND conversation_id = ?
         AND status NOT IN (${CLOSED_TASK_STATUSES.map(() => '?').join(', ')})`,
      userId,
      conversationId,
      ...CLOSED_TASK_STATUSES
    );
    const openTasks = taskRows.filter((row) =>
      isUserVisibleTask(
        { kind: row.kind as AgentTaskKind, status: row.status as AgentTaskStatus },
        { hasAttempts: row.attempts > 0 }
      )
    ).length;

    const taskApprovals = await this.db.getFirstAsync<CountRow>(
      `SELECT COUNT(*) AS count FROM agent_task_approvals ap
       INNER JOIN agent_tasks t ON t.id = ap.task_id
       WHERE ap.user_id = ? AND ap.state = 'pending' AND t.conversation_id = ?`,
      userId,
      conversationId
    );
    const actionApprovals = await this.db.getFirstAsync<CountRow>(
      `SELECT COUNT(*) AS count FROM agent_actions
       WHERE user_id = ? AND conversation_id = ? AND status = 'awaiting_approval'`,
      userId,
      conversationId
    );
    const pendingApprovals =
      (taskApprovals?.count ?? 0) + (actionApprovals?.count ?? 0);

    const unreadRow = channel.muted
      ? null
      : await this.db.getFirstAsync<CountRow>(
          `SELECT COUNT(*) AS count FROM messages m
           WHERE m.conversation_id = ? AND m.role = 'assistant'
             AND m.created_at > COALESCE(?, 0)
             AND COALESCE(
               CASE WHEN json_valid(m.meta) THEN json_extract(m.meta, '$.kind') END,
               ''
             ) <> 'welcome'`,
          conversationId,
          channel.lastReadAt
        );

    const activityRow = await this.db.getFirstAsync<{ last_activity_at: number | null }>(
      'SELECT MAX(created_at) AS last_activity_at FROM messages WHERE conversation_id = ?',
      conversationId
    );

    const lastUserRow = await this.db.getFirstAsync<{ id: number }>(
      `SELECT id FROM messages
       WHERE conversation_id = ? AND role = 'user'
       ORDER BY id DESC LIMIT 1`,
      conversationId
    );
    const trailingRows = await this.db.getAllAsync<{ meta: string | null }>(
      `SELECT meta FROM messages
       WHERE conversation_id = ? AND role = 'assistant' AND id > ?
       ORDER BY id DESC LIMIT 20`,
      conversationId,
      lastUserRow?.id ?? 0
    );
    const awaitingReply = trailingRows.filter((row) => {
      if (!row.meta) {
        return false;
      }

      try {
        const meta = JSON.parse(row.meta) as { expectsReply?: unknown; buddy?: unknown };
        return meta.expectsReply === true && !meta.buddy;
      } catch {
        return false;
      }
    }).length;

    return {
      openTasks,
      pendingApprovals,
      awaitingReply,
      unread: unreadRow?.count ?? 0,
      lastActivityAt: activityRow?.last_activity_at ?? null,
    };
  }

  /**
   * The first active channel bound to a plugin. Plugins post into one stable
   * channel; a second binding is never created silently.
   */
  async findChannelByPluginId(
    userId: number,
    pluginId: string
  ): Promise<Channel | null> {
    const normalized = normalizeChannelPluginId(pluginId);

    if (!normalized) {
      return null;
    }

    const row = await this.db.getFirstAsync<ChannelRow>(
      `${CHANNEL_SELECT}
       WHERE c.user_id = ? AND c.plugin_id = ? AND c.archived_at IS NULL
       ORDER BY c.created_at ASC
       LIMIT 1`,
      userId,
      normalized
    );

    return row ? toChannel(row) : null;
  }

  async createChannel(userId: number, input: ChannelInput): Promise<Channel> {
    const name = normalizeChannelName(input.name);
    assertValidName(name);
    const pluginId = normalizeChannelPluginId(input.pluginId);
    const ownerAgentId = normalizeChannelOwnerAgentId(input.ownerAgentId);
    const onlyBoundPluginTools = normalizeChannelOnlyBoundPluginTools(
      input.onlyBoundPluginTools
    );
    const icon = normalizeChannelIcon(input.icon);
    const purpose = normalizeChannelPurpose(input.purpose);

    return runInTransaction(this.db, async () => {
      const count = await this.db.getFirstAsync<CountRow>(
        'SELECT COUNT(*) AS count FROM channels WHERE user_id = ? AND archived_at IS NULL',
        userId
      );

      if ((count?.count ?? 0) >= MAX_CHANNELS) {
        throw new ChannelError(
          'limit-reached',
          `You can keep up to ${MAX_CHANNELS} channels. Archive one to make room.`
        );
      }

      const duplicate = await this.db.getFirstAsync<{ id: string }>(
        'SELECT id FROM channels WHERE user_id = ? AND name = ? COLLATE NOCASE LIMIT 1',
        userId,
        name
      );

      if (duplicate) {
        throw new ChannelError('name-taken', `A channel named “${name}” already exists.`);
      }

      const position = await this.db.getFirstAsync<PositionRow>(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM channels WHERE user_id = ?',
        userId
      );
      const id = createChannelId();
      const now = Date.now();

      await this.db.runAsync(
        `INSERT INTO channels
           (id, user_id, name, icon, purpose, plugin_id, owner_agent_id,
            only_bound_plugin_tools, position, muted, last_read_at, archived_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?)`,
        id,
        userId,
        name,
        icon,
        purpose,
        pluginId,
        ownerAgentId,
        onlyBoundPluginTools ? 1 : 0,
        position?.next_position ?? 0,
        now
      );

      const created = await this.readChannel(userId, id);

      if (!created) {
        throw new Error('The channel could not be read back after creation.');
      }

      return created;
    });
  }

  /**
   * Promotes an existing plain conversation into a channel: the new channel
   * row and the conversation's `channel_id` move together in one transaction,
   * so the thread becomes the channel's single conversation. A conversation
   * that already belongs to a channel is rejected, never stolen.
   */
  async saveConversationAsChannel(
    userId: number,
    conversationId: number,
    input: ChannelInput
  ): Promise<Channel> {
    const name = normalizeChannelName(input.name);
    assertValidName(name);
    const pluginId = normalizeChannelPluginId(input.pluginId);
    const ownerAgentId = normalizeChannelOwnerAgentId(input.ownerAgentId);
    const onlyBoundPluginTools = normalizeChannelOnlyBoundPluginTools(
      input.onlyBoundPluginTools
    );
    const icon = normalizeChannelIcon(input.icon);
    const purpose = normalizeChannelPurpose(input.purpose);

    return runInTransaction(this.db, async () => {
      const count = await this.db.getFirstAsync<CountRow>(
        'SELECT COUNT(*) AS count FROM channels WHERE user_id = ? AND archived_at IS NULL',
        userId
      );

      if ((count?.count ?? 0) >= MAX_CHANNELS) {
        throw new ChannelError(
          'limit-reached',
          `You can keep up to ${MAX_CHANNELS} channels. Archive one to make room.`
        );
      }

      const duplicate = await this.db.getFirstAsync<{ id: string }>(
        'SELECT id FROM channels WHERE user_id = ? AND name = ? COLLATE NOCASE LIMIT 1',
        userId,
        name
      );

      if (duplicate) {
        throw new ChannelError('name-taken', `A channel named “${name}” already exists.`);
      }

      const conversation = await this.db.getFirstAsync<{
        id: number;
        channel_id: string | null;
      }>(
        'SELECT id, channel_id FROM conversations WHERE id = ? AND user_id = ? LIMIT 1',
        conversationId,
        userId
      );

      if (!conversation) {
        throw new ChannelError('not-found', 'That chat no longer exists.');
      }

      if (conversation.channel_id) {
        throw new ChannelError(
          'already-channel',
          'That chat already belongs to a channel.'
        );
      }

      const position = await this.db.getFirstAsync<PositionRow>(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM channels WHERE user_id = ?',
        userId
      );
      const id = createChannelId();
      const now = Date.now();

      await this.db.runAsync(
        `INSERT INTO channels
           (id, user_id, name, icon, purpose, plugin_id, owner_agent_id,
            only_bound_plugin_tools, position, muted, last_read_at, archived_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?)`,
        id,
        userId,
        name,
        icon,
        purpose,
        pluginId,
        ownerAgentId,
        onlyBoundPluginTools ? 1 : 0,
        position?.next_position ?? 0,
        now
      );

      const attached = await this.db.runAsync(
        `UPDATE conversations
         SET channel_id = ?, title = ?, updated_at = ?
         WHERE id = ? AND user_id = ? AND channel_id IS NULL`,
        id,
        name,
        now,
        conversationId,
        userId
      );

      if (attached.changes !== 1) {
        throw new ChannelError(
          'already-channel',
          'That chat already belongs to a channel.'
        );
      }

      const created = await this.readChannel(userId, id);

      if (!created) {
        throw new Error('The channel could not be read back after creation.');
      }

      return created;
    });
  }

  /**
   * Partial edit for name, icon, purpose and plugin label. Omitted fields keep
   * their stored value; validation and the uniqueness check stay server-side.
   */
  async updateChannel(
    userId: number,
    channelId: string,
    input: ChannelUpdateInput
  ): Promise<Channel> {
    const hasName = input.name !== undefined;
    const hasIcon = input.icon !== undefined;
    const hasPurpose = input.purpose !== undefined;
    const hasPlugin = input.pluginId !== undefined;
    const hasOwner = input.ownerAgentId !== undefined;
    const hasOnlyBoundPluginTools = input.onlyBoundPluginTools !== undefined;
    const hasSet = input.setId !== undefined;
    const name = hasName ? normalizeChannelName(input.name ?? '') : null;

    if (name !== null) {
      assertValidName(name);
    }

    return runInTransaction(this.db, async () => {
      const current = await this.readChannel(userId, channelId);

      if (!current) {
        throw new ChannelError('not-found', 'That channel no longer exists.');
      }

      if (name !== null) {
        const duplicate = await this.db.getFirstAsync<{ id: string }>(
          `SELECT id FROM channels
           WHERE user_id = ? AND name = ? COLLATE NOCASE AND id <> ?
           LIMIT 1`,
          userId,
          name,
          channelId
        );

        if (duplicate) {
          throw new ChannelError('name-taken', `A channel named “${name}” already exists.`);
        }

        await this.db.runAsync(
          'UPDATE channels SET name = ? WHERE id = ? AND user_id = ?',
          name,
          channelId,
          userId
        );

        if (name !== current.name) {
          await this.db.runAsync(
            `UPDATE conversations
             SET title = ?, updated_at = ?
             WHERE channel_id = ? AND user_id = ?`,
            name,
            Date.now(),
            channelId,
            userId
          );
        }
      }

      if (hasIcon) {
        await this.db.runAsync(
          'UPDATE channels SET icon = ? WHERE id = ? AND user_id = ?',
          normalizeChannelIcon(input.icon),
          channelId,
          userId
        );
      }

      if (hasPurpose) {
        await this.db.runAsync(
          'UPDATE channels SET purpose = ? WHERE id = ? AND user_id = ?',
          normalizeChannelPurpose(input.purpose),
          channelId,
          userId
        );
      }

      if (hasPlugin) {
        await this.db.runAsync(
          'UPDATE channels SET plugin_id = ? WHERE id = ? AND user_id = ?',
          normalizeChannelPluginId(input.pluginId),
          channelId,
          userId
        );
      }

      if (hasOwner) {
        await this.db.runAsync(
          'UPDATE channels SET owner_agent_id = ? WHERE id = ? AND user_id = ?',
          normalizeChannelOwnerAgentId(input.ownerAgentId),
          channelId,
          userId
        );
      }

      if (hasOnlyBoundPluginTools) {
        await this.db.runAsync(
          'UPDATE channels SET only_bound_plugin_tools = ? WHERE id = ? AND user_id = ?',
          normalizeChannelOnlyBoundPluginTools(input.onlyBoundPluginTools) ? 1 : 0,
          channelId,
          userId
        );
      }

      if (hasSet) {
        // Shared with assignChannelToSet so the set stays user-scoped, but the
        // write joins this transaction instead of opening a nested one.
        await this.assignChannelToSetInTransaction(userId, channelId, input.setId ?? null);
      }

      const updated = await this.readChannel(userId, channelId);

      if (!updated) {
        throw new ChannelError('not-found', 'That channel no longer exists.');
      }

      return updated;
    });
  }

  async renameChannel(
    userId: number,
    channelId: string,
    rawName: string
  ): Promise<Channel> {
    return this.updateChannel(userId, channelId, { name: rawName });
  }

  async setChannelMuted(
    userId: number,
    channelId: string,
    muted: boolean
  ): Promise<Channel> {
    return runInTransaction(this.db, async () => {
      const current = await this.readChannel(userId, channelId);

      if (!current) {
        throw new ChannelError('not-found', 'That channel no longer exists.');
      }

      await this.db.runAsync(
        'UPDATE channels SET muted = ? WHERE id = ? AND user_id = ?',
        muted ? 1 : 0,
        channelId,
        userId
      );

      return { ...current, muted };
    });
  }

  async setChannelPlugin(
    userId: number,
    channelId: string,
    pluginId: string | null
  ): Promise<Channel> {
    return this.updateChannel(userId, channelId, { pluginId });
  }

  async archiveChannel(userId: number, channelId: string): Promise<void> {
    await runInTransaction(this.db, async () => {
      const current = await this.readChannel(userId, channelId);

      if (!current) {
        throw new ChannelError('not-found', 'That channel no longer exists.');
      }

      await this.db.runAsync(
        'UPDATE channels SET archived_at = ? WHERE id = ? AND user_id = ?',
        Date.now(),
        channelId,
        userId
      );
    });
  }

  /** Moves one active channel to a flat index, then renumbers the whole list. */
  async moveChannel(
    userId: number,
    channelId: string,
    targetIndex: number
  ): Promise<void> {
    await runInTransaction(this.db, async () => {
      const rows = await this.db.getAllAsync<{ id: string }>(
        `SELECT id FROM channels
         WHERE user_id = ? AND archived_at IS NULL
         ORDER BY position ASC, created_at ASC`,
        userId
      );
      const sourceIndex = rows.findIndex((row) => row.id === channelId);

      if (sourceIndex < 0) {
        throw new ChannelError('not-found', 'That channel no longer exists.');
      }

      const bounded = Math.max(
        0,
        Math.min(rows.length - 1, Number.isFinite(targetIndex) ? Math.trunc(targetIndex) : sourceIndex)
      );

      if (bounded === sourceIndex) {
        return;
      }

      const [moved] = rows.splice(sourceIndex, 1);
      rows.splice(bounded, 0, moved);

      for (let index = 0; index < rows.length; index += 1) {
        await this.db.runAsync(
          'UPDATE channels SET position = ? WHERE id = ? AND user_id = ?',
          index,
          rows[index].id,
          userId
        );
      }
    });
  }

  private async readSet(userId: number, setId: string): Promise<ChannelSet | null> {
    const row = await this.db.getFirstAsync<ChannelSetRow>(
      `SELECT id, user_id, name, icon, position, created_at, archived_at
       FROM channel_sets
       WHERE id = ? AND user_id = ?
       LIMIT 1`,
      setId,
      userId
    );

    return row ? toChannelSet(row) : null;
  }

  /** Active sets by default; archived sets stay readable on request. */
  async listSets(
    userId: number,
    options: { includeArchived?: boolean } = {}
  ): Promise<ChannelSet[]> {
    const rows = await this.db.getAllAsync<ChannelSetRow>(
      `SELECT id, user_id, name, icon, position, created_at, archived_at
       FROM channel_sets
       WHERE user_id = ? ${options.includeArchived ? '' : 'AND archived_at IS NULL'}
       ORDER BY position ASC, created_at ASC`,
      userId
    );

    return rows.map(toChannelSet);
  }

  async createSet(userId: number, input: ChannelSetInput): Promise<ChannelSet> {
    const name = normalizeSetName(input.name);
    assertValidSetName(name);
    const icon = normalizeChannelIcon(input.icon);

    return runInTransaction(this.db, async () => {
      const count = await this.db.getFirstAsync<CountRow>(
        'SELECT COUNT(*) AS count FROM channel_sets WHERE user_id = ? AND archived_at IS NULL',
        userId
      );

      if ((count?.count ?? 0) >= MAX_SETS) {
        throw new ChannelError(
          'set-limit-reached',
          `You can keep up to ${MAX_SETS} sets. Archive or delete one to make room.`
        );
      }

      await assertSetNameAvailable(this.db, userId, name);

      const position = await this.db.getFirstAsync<PositionRow>(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next_position FROM channel_sets WHERE user_id = ?',
        userId
      );
      const id = createChannelSetId();
      const now = Date.now();

      await this.db.runAsync(
        `INSERT INTO channel_sets
           (id, user_id, name, icon, position, created_at, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        id,
        userId,
        name,
        icon,
        position?.next_position ?? 0,
        now
      );

      const created = await this.readSet(userId, id);

      if (!created) {
        throw new Error('The set could not be read back after creation.');
      }

      return created;
    });
  }

  async renameSet(userId: number, setId: string, rawName: string): Promise<ChannelSet> {
    const name = normalizeSetName(rawName);
    assertValidSetName(name);

    return runInTransaction(this.db, async () => {
      const current = await this.readSet(userId, setId);

      if (!current) {
        throw new ChannelError('not-found', 'That set no longer exists.');
      }

      if (name !== current.name) {
        await assertSetNameAvailable(this.db, userId, name, setId);
        await this.db.runAsync(
          'UPDATE channel_sets SET name = ? WHERE id = ? AND user_id = ?',
          name,
          setId,
          userId
        );
      }

      const updated = await this.readSet(userId, setId);

      if (!updated) {
        throw new ChannelError('not-found', 'That set no longer exists.');
      }

      return updated;
    });
  }

  /**
   * Applies one explicit order. Ids the user does not own (or that no longer
   * exist) are ignored; active sets missing from the list keep their relative
   * order at the end.
   */
  async reorderSets(
    userId: number,
    orderedSetIds: readonly string[]
  ): Promise<ChannelSet[]> {
    return runInTransaction(this.db, async () => {
      const rows = await this.db.getAllAsync<{ id: string }>(
        `SELECT id FROM channel_sets
         WHERE user_id = ? AND archived_at IS NULL
         ORDER BY position ASC, created_at ASC`,
        userId
      );
      const known = rows.map((row) => row.id);
      const knownIds = new Set(known);
      const seen = new Set<string>();
      const next: string[] = [];

      for (const id of orderedSetIds) {
        if (knownIds.has(id) && !seen.has(id)) {
          seen.add(id);
          next.push(id);
        }
      }

      for (const id of known) {
        if (!seen.has(id)) {
          next.push(id);
        }
      }

      for (let index = 0; index < next.length; index += 1) {
        await this.db.runAsync(
          'UPDATE channel_sets SET position = ? WHERE id = ? AND user_id = ?',
          index,
          next[index],
          userId
        );
      }

      return this.listSets(userId);
    });
  }

  /** Hides a set but never touches its channels or their conversations. */
  async archiveSet(userId: number, setId: string, now = Date.now()): Promise<void> {
    await runInTransaction(this.db, async () => {
      const result = await this.db.runAsync(
        `UPDATE channel_sets
         SET archived_at = COALESCE(archived_at, ?)
         WHERE id = ? AND user_id = ?`,
        now,
        setId,
        userId
      );

      if (result.changes === 0) {
        throw new ChannelError('not-found', 'That set no longer exists.');
      }
    });
  }

  /**
   * Removes a set and moves its channels to ungrouped. Channels, conversations
   * and messages are never deleted here.
   */
  async deleteSet(userId: number, setId: string): Promise<void> {
    await runInTransaction(this.db, async () => {
      const existing = await this.db.getFirstAsync<{ id: string }>(
        'SELECT id FROM channel_sets WHERE id = ? AND user_id = ? LIMIT 1',
        setId,
        userId
      );

      if (!existing) {
        throw new ChannelError('not-found', 'That set no longer exists.');
      }

      await this.db.runAsync(
        'UPDATE channels SET set_id = NULL WHERE user_id = ? AND set_id = ?',
        userId,
        setId
      );
      await this.db.runAsync(
        'DELETE FROM channel_sets WHERE id = ? AND user_id = ?',
        setId,
        userId
      );
    });
  }

  /**
   * Validates ownership and writes set membership. Callers must already be
   * inside a transaction; `assignChannelToSet` and `updateChannel` both are.
   */
  private async assignChannelToSetInTransaction(
    userId: number,
    channelId: string,
    setId: string | null
  ): Promise<void> {
    const channel = await this.readChannel(userId, channelId);

    if (!channel) {
      throw new ChannelError('not-found', 'That channel no longer exists.');
    }

    if (setId !== null && !(await this.readSet(userId, setId))) {
      throw new ChannelError('not-found', 'That set no longer exists.');
    }

    await this.db.runAsync(
      'UPDATE channels SET set_id = ? WHERE id = ? AND user_id = ?',
      setId,
      channelId,
      userId
    );
  }

  /** Moves one channel into a set, or to ungrouped when `setId` is null. */
  async assignChannelToSet(
    userId: number,
    channelId: string,
    setId: string | null
  ): Promise<Channel> {
    return runInTransaction(this.db, async () => {
      await this.assignChannelToSetInTransaction(userId, channelId, setId);

      const updated = await this.readChannel(userId, channelId);

      if (!updated) {
        throw new ChannelError('not-found', 'That channel no longer exists.');
      }

      return updated;
    });
  }

  /**
   * One channel owns exactly one conversation. The partial unique index on
   * conversations.channel_id is the final guard if two opens race.
   */
  async getOrCreateChannelConversation(
    userId: number,
    channelId: string
  ): Promise<ChannelConversation> {
    return runInTransaction(this.db, async () => {
      const channel = await this.readChannel(userId, channelId);

      if (!channel) {
        throw new ChannelError('not-found', 'That channel no longer exists.');
      }

      const existing = await this.db.getFirstAsync<ConversationRow>(
        'SELECT id FROM conversations WHERE user_id = ? AND channel_id = ? LIMIT 1',
        userId,
        channelId
      );

      if (existing) {
        return { channel, conversationId: existing.id };
      }

      const now = Date.now();

      await this.db.runAsync(
        `INSERT OR IGNORE INTO conversations
           (user_id, title, agent_id, channel_id, created_at, updated_at)
         VALUES (?, ?, 'master', ?, ?, ?)`,
        userId,
        fitChannelName(channel.name) || 'Channel',
        channelId,
        now,
        now
      );

      const created = await this.db.getFirstAsync<ConversationRow>(
        'SELECT id FROM conversations WHERE user_id = ? AND channel_id = ? LIMIT 1',
        userId,
        channelId
      );

      if (!created) {
        throw new Error('The channel conversation could not be created.');
      }

      return { channel, conversationId: created.id };
    });
  }

  /** Focus/foreground only. Never called while the app is backgrounded. */
  async markChannelRead(
    userId: number,
    channelId: string,
    readAt = Date.now()
  ): Promise<boolean> {
    return runInTransaction(this.db, async () => {
      const result = await this.db.runAsync(
        `UPDATE channels
         SET last_read_at = CASE
               WHEN last_read_at IS NULL OR last_read_at < ? THEN ?
               ELSE last_read_at
             END
         WHERE id = ? AND user_id = ?`,
        readAt,
        readAt,
        channelId,
        userId
      );

      return result.changes > 0;
    });
  }

  /** Used by the editor to avoid offering an exact duplicate name. */
  async suggestChannelName(userId: number, base: string): Promise<string> {
    return uniqueChannelName(this.db, userId, base);
  }
}

const stores = new WeakMap<SQLiteDatabase, SqliteChannelStore>();

export function getChannelStore(db: SQLiteDatabase): SqliteChannelStore {
  const cached = stores.get(db);

  if (cached) {
    return cached;
  }

  const store = new SqliteChannelStore(db);
  stores.set(db, store);
  return store;
}
