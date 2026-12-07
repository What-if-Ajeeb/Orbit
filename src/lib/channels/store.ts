import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '../db-transaction';
import {
  ChannelError,
  MAX_CHANNELS,
  fitChannelName,
  isValidChannelName,
  normalizeChannelIcon,
  normalizeChannelName,
  normalizeChannelOnlyBoundPluginTools,
  normalizeChannelPluginId,
  normalizeChannelPurpose,
  type Channel,
  type ChannelConversation,
  type ChannelInput,
  type ChannelUpdateInput,
} from './types';

type ChannelRow = {
  id: string;
  user_id: number;
  name: string;
  icon: string | null;
  purpose: string | null;
  plugin_id: string | null;
  only_bound_plugin_tools: number;
  position: number;
  muted: number;
  last_read_at: number | null;
  archived_at: number | null;
  created_at: number;
  conversation_id: number | null;
  unread: number;
};

type CountRow = { count: number };
type PositionRow = { next_position: number };
type ConversationRow = { id: number };

const CHANNEL_SELECT = `
  SELECT c.id, c.user_id, c.name, c.icon, c.purpose, c.plugin_id,
         c.only_bound_plugin_tools, c.position, c.muted,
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

/** Local-only IDs. Channels are namespaced by user through the table, not the id. */
function createChannelId(): string {
  const random = Math.random().toString(36).slice(2, 8);

  return `ch_${Date.now().toString(36)}_${random}`;
}

function assertValidName(name: string): void {
  if (!isValidChannelName(name)) {
    throw new ChannelError(
      'invalid-name',
      'Channel names must be between 1 and 40 characters.'
    );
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
           (id, user_id, name, icon, purpose, plugin_id, only_bound_plugin_tools,
            position, muted, last_read_at, archived_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?)`,
        id,
        userId,
        name,
        icon,
        purpose,
        pluginId,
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
           (id, user_id, name, icon, purpose, plugin_id, only_bound_plugin_tools,
            position, muted, last_read_at, archived_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?)`,
        id,
        userId,
        name,
        icon,
        purpose,
        pluginId,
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
    const hasOnlyBoundPluginTools = input.onlyBoundPluginTools !== undefined;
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

      if (hasOnlyBoundPluginTools) {
        await this.db.runAsync(
          'UPDATE channels SET only_bound_plugin_tools = ? WHERE id = ? AND user_id = ?',
          normalizeChannelOnlyBoundPluginTools(input.onlyBoundPluginTools) ? 1 : 0,
          channelId,
          userId
        );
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
