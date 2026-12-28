import type { SQLiteDatabase } from 'expo-sqlite';

import { buildFtsQuery } from '@/engine/chat/chat-search';
import { runInTransaction } from '@/platform/database/db-transaction';
import { rewardChatMessage } from '@/engine/buddy/rewards';
import { isArtifactType, type ArtifactRef, type ArtifactType } from '@/engine/artifacts/types';
import type { AgentTaskVerification } from '@/engine/agent-runtime/types';

export type ChatRole = 'user' | 'assistant';

export type ChatAttachment = {
  id: string;
  name: string;
  kind: 'image' | 'document';
  mimeType: string;
  uri: string;
  size: number | null;
  /** Plain text extracted from small text documents; never contains secrets from SecureStore. */
  textPreview?: string;
};

export type ToolExecutionStatus = 'running' | 'success' | 'error' | 'denied';

/** Plain-language identity of a declarative skill run, safe to show in chat. */
export type ToolSkillMeta = {
  id: string;
  name: string;
  description: string;
  capability: string;
};

export type ToolExecutionEvent = {
  id: string;
  toolName: string;
  status: ToolExecutionStatus;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  summary: string;
  detail?: string;
  policyDecision?: 'allow' | 'deny' | 'ask';
  /** Present when this event is a skill run rather than a single tool call. */
  skill?: ToolSkillMeta;
};

/**
 * Marks rows that belong to an ask-by-name Buddy exchange. These rows are
 * visible in chat but never enter an agent prompt, recall query, or tool flow.
 */
export type ChatBuddyMeta = {
  source: 'user' | 'ai' | 'local';
  offline?: boolean;
  asked?: boolean;
  speciesId?: string;
  formId?: string;
};

export type MessageFeedback = 'like' | 'dislike';

export type WelcomeTrigger = 'channel-first-open' | 'user-first-chat';

/** Local starter context for the one-time welcome assistant message. */
export type ChatWelcomeMeta = {
  trigger: WelcomeTrigger;
  starters: string[];
};

export type ChatPluginPostMeta = {
  title: string;
  /** Validated `/plugin/<pluginId>` deep link, or null for a plain post. */
  url: string | null;
};

export type ChatStatusOverviewMeta = {
  /** Channel chips rendered under a deterministic status answer. */
  channels: { channelId: string; name: string; deepLink: string }[];
};

export type ChatMessageMeta = {
  /** Marks a locally generated row that must never reach the agent prompt. */
  kind?: 'welcome' | 'brief' | 'alert' | 'plugin_post';
  welcome?: ChatWelcomeMeta;
  /** Plugin that posted a `plugin_post` row. */
  pluginId?: string;
  pluginPost?: ChatPluginPostMeta;
  /** Channel chips for a deterministic status-overview answer. */
  statusOverview?: ChatStatusOverviewMeta;
  /** Set by local monitoring rows that are waiting for a user reply. */
  expectsReply?: boolean;
  /** Shows the AI badge on an opt-in AI-generated brief. */
  aiGenerated?: boolean;
  attachments?: ChatAttachment[];
  buddy?: ChatBuddyMeta;
  toolEvents?: ToolExecutionEvent[];
  agentId?: string | null;
  /** Durable task status attached to the assistant reply that produced it. */
  agentTaskId?: string | null;
  agentStatus?: string | null;
  agentVerified?: boolean | null;
  /** True when this reply stopped early and is not a complete answer. */
  interrupted?: boolean;
  verification?: AgentTaskVerification | null;
  /** Idempotency key shared by the user and assistant rows of one turn. */
  turnKey?: string;
  /** Persisted user reaction to an assistant reply. */
  feedback?: MessageFeedback;
  /** Legacy persistence fields kept here so meta payloads stay type-safe. */
  traces?: string[];
  artifacts?: ArtifactRef[];
};

export type ChatMessage = {
  id: number;
  role: ChatRole;
  content: string;
  traces: string[];
  /** Artifacts created or updated by this assistant message. */
  artifacts: ArtifactRef[];
  createdAt: number;
} & ChatMessageMeta;

export type Conversation = {
  id: number;
  userId: number;
  title: string;
  messageCount: number;
  agentId: string | null;
  /** Set when this conversation belongs to a channel. */
  channelId: string | null;
  createdAt: number;
  updatedAt: number;
};

/**
 * Storage seam for conversations. The SQLite provider below is the default;
 * another provider can implement this interface without changing the screens
 * or the agent.
 */
export type ChatStore = {
  listConversations(
    userId: number,
    limit?: number,
    agentId?: string | null,
    options?: { excludeChannels?: boolean }
  ): Promise<Conversation[]>;
  getConversation(userId: number, conversationId: number): Promise<Conversation | null>;
  createConversation(userId: number, title?: string, agentId?: string | null): Promise<Conversation>;
  renameConversation(
    userId: number,
    conversationId: number,
    title: string
  ): Promise<Conversation>;
  listMessages(
    userId: number,
    conversationId: number,
    limit?: number,
    options?: { beforeId?: number }
  ): Promise<ChatMessage[]>;
  /** Local storage usage for one conversation (content + metadata). */
  conversationUsage(
    userId: number,
    conversationId: number
  ): Promise<{ messages: number; bytes: number }>;
  /** Bounded, parameterised keyword search scoped to one conversation. */
  searchMessages(
    userId: number,
    conversationId: number,
    query: string,
    limit?: number
  ): Promise<ChatMessage[]>;
  /** Ranked full-text search across every conversation owned by the user. */
  searchAllMessages(
    userId: number,
    query: string,
    limit?: number
  ): Promise<GlobalMessageSearchHit[]>;
  addMessage(
    userId: number,
    conversationId: number,
    role: ChatRole,
    content: string,
    traces?: string[],
    artifacts?: ArtifactRef[],
    meta?: ChatMessageMeta
  ): Promise<ChatMessage>;
  /** Replaces one message in place so regenerate/retry never leaves a stale copy. */
  updateMessage(
    userId: number,
    conversationId: number,
    messageId: number,
    content: string,
    traces?: string[],
    artifacts?: ArtifactRef[],
    meta?: ChatMessageMeta
  ): Promise<ChatMessage | null>;
  /** Persists or clears one Like/Dislike reaction without rewriting the reply. */
  setMessageFeedback(
    userId: number,
    conversationId: number,
    messageId: number,
    feedback: MessageFeedback | null
  ): Promise<ChatMessage | null>;
  deleteConversation(userId: number, conversationId: number): Promise<void>;
  clearAllChat(userId: number): Promise<void>;
};

type MessageRow = {
  id: number;
  role: string;
  content: string;
  meta: string | null;
  created_at: number;
};

export type GlobalMessageSearchHit = {
  conversationId: number;
  conversationTitle: string;
  message: ChatMessage;
};

type ConversationRow = {
  id: number;
  user_id: number;
  title: string;
  message_count: number;
  agent_id: string | null;
  channel_id: string | null;
  created_at: number;
  updated_at: number;
};

const CONVERSATION_SELECT = `
  SELECT c.id, c.user_id, c.title, c.agent_id, c.channel_id, c.created_at, c.updated_at,
    c.message_count AS message_count
  FROM conversations c
`;

function parseTraces(meta: string | null): string[] {
  if (!meta) {
    return [];
  }

  try {
    const value = JSON.parse(meta) as { traces?: unknown };

    if (!Array.isArray(value.traces)) {
      return [];
    }

    return value.traces.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
}

/** Reads artifact refs from message meta; messages written before artifacts keep working. */
function parseArtifacts(meta: string | null): ArtifactRef[] {
  if (!meta) {
    return [];
  }

  try {
    const value = JSON.parse(meta) as { artifacts?: unknown };

    if (!Array.isArray(value.artifacts)) {
      return [];
    }

    const refs: ArtifactRef[] = [];

    for (const item of value.artifacts) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        continue;
      }

      const candidate = item as Record<string, unknown>;

      if (
        typeof candidate.id === 'string' &&
        typeof candidate.title === 'string' &&
        isArtifactType(candidate.type) &&
        typeof candidate.version === 'number' &&
        candidate.version >= 1
      ) {
        refs.push({
          id: candidate.id,
          title: candidate.title,
          type: candidate.type as ArtifactType,
          version: candidate.version,
        });
      }
    }

    return refs;
  } catch {
    return [];
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseMeta(meta: string | null): Record<string, unknown> {
  if (!meta) {
    return {};
  }

  try {
    const value: unknown = JSON.parse(meta);
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

function parseBuddyMeta(meta: string | null): ChatBuddyMeta | undefined {
  const value = parseMeta(meta).buddy;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const candidate = value as Record<string, unknown>;
  if (candidate.source !== 'user' && candidate.source !== 'ai' && candidate.source !== 'local') {
    return undefined;
  }

  return {
    source: candidate.source,
    ...(typeof candidate.offline === 'boolean' ? { offline: candidate.offline } : {}),
    ...(candidate.asked === true ? { asked: true } : {}),
    ...(typeof candidate.speciesId === 'string' ? { speciesId: candidate.speciesId } : {}),
    ...(typeof candidate.formId === 'string' ? { formId: candidate.formId } : {}),
  };
}

function parseWelcomeMeta(meta: string | null): ChatWelcomeMeta | undefined {
  const value = parseMeta(meta).welcome;

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as Record<string, unknown>;
  const trigger =
    candidate.trigger === 'channel-first-open' || candidate.trigger === 'user-first-chat'
      ? candidate.trigger
      : null;
  const starters = Array.isArray(candidate.starters)
    ? candidate.starters
        .filter((starter): starter is string => typeof starter === 'string')
        .map((starter) => starter.trim())
        .filter(Boolean)
        .slice(0, 3)
    : [];

  if (!trigger || starters.length !== 3) {
    return undefined;
  }

  return { trigger, starters };
}

function normalizeStatusOverviewMeta(value: unknown): ChatStatusOverviewMeta | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const channels = (value as { channels?: unknown }).channels;

  if (!Array.isArray(channels)) {
    return undefined;
  }

  const normalized = channels
    .slice(0, 12)
    .flatMap((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return [];
      }

      const candidate = entry as { channelId?: unknown; name?: unknown; deepLink?: unknown };
      const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';

      if (
        typeof candidate.channelId !== 'string' ||
        !candidate.channelId.trim() ||
        !name ||
        typeof candidate.deepLink !== 'string' ||
        !candidate.deepLink.startsWith('/channels/') ||
        candidate.deepLink.length > 300
      ) {
        return [];
      }

      return [
        {
          channelId: candidate.channelId.slice(0, 120),
          name: name.slice(0, 80),
          deepLink: candidate.deepLink,
        },
      ];
    });

  return normalized.length > 0 ? { channels: normalized } : undefined;
}

function parseStatusOverviewMeta(meta: string | null): ChatStatusOverviewMeta | undefined {
  return normalizeStatusOverviewMeta(parseMeta(meta).statusOverview);
}

function parsePluginPostMeta(meta: string | null): ChatPluginPostMeta | undefined {
  const value = parseMeta(meta).pluginPost;

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }

  const candidate = value as { title?: unknown; url?: unknown };
  const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';

  if (!title) {
    return undefined;
  }

  return {
    title: title.slice(0, 120),
    url:
      typeof candidate.url === 'string' &&
      candidate.url.startsWith('/plugin/') &&
      candidate.url.length <= 300
        ? candidate.url
        : null,
  };
}

function parseAgentVerification(meta: string | null): AgentTaskVerification | null {
  const value = parseMeta(meta).verification;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const candidate = value as Record<string, unknown>;
  if (typeof candidate.verified !== 'boolean' || typeof candidate.reason !== 'string') {
    return null;
  }

  return candidate as unknown as AgentTaskVerification;
}

function parseAttachments(meta: string | null): ChatAttachment[] {
  const value = parseMeta(meta).attachments;

  if (!Array.isArray(value)) {
    return [];
  }

  const attachments: ChatAttachment[] = [];

  for (const item of value) {
    if (!isRecord(item)) {
      continue;
    }

    const { id, name, kind, mimeType, uri, size, textPreview } = item;

    if (
      typeof id !== 'string' ||
      typeof name !== 'string' ||
      (kind !== 'image' && kind !== 'document') ||
      typeof mimeType !== 'string' ||
      typeof uri !== 'string'
    ) {
      continue;
    }

    attachments.push({
      id,
      name,
      kind,
      mimeType,
      uri,
      size: typeof size === 'number' && Number.isFinite(size) ? size : null,
      ...(typeof textPreview === 'string' ? { textPreview } : {}),
    });
  }

  return attachments;
}

function parseToolEvents(meta: string | null): ToolExecutionEvent[] {
  const value = parseMeta(meta).toolEvents;

  if (!Array.isArray(value)) {
    return [];
  }

  const events: ToolExecutionEvent[] = [];

  for (const item of value) {
    if (!isRecord(item)) {
      continue;
    }

    const { id, toolName, status, startedAt, endedAt, durationMs, summary, detail, policyDecision, skill } =
      item;

    if (
      typeof id !== 'string' ||
      typeof toolName !== 'string' ||
      (status !== 'running' && status !== 'success' && status !== 'error' && status !== 'denied') ||
      typeof startedAt !== 'number' ||
      typeof summary !== 'string'
    ) {
      continue;
    }

    const parsedSkill =
      isRecord(skill) &&
      typeof skill.id === 'string' &&
      typeof skill.name === 'string' &&
      typeof skill.description === 'string' &&
      typeof skill.capability === 'string'
        ? {
            id: skill.id.slice(0, 120),
            name: skill.name.slice(0, 120),
            description: skill.description.slice(0, 240),
            capability: skill.capability.slice(0, 120),
          }
        : undefined;

    events.push({
      id,
      toolName,
      status,
      startedAt,
      summary,
      ...(typeof endedAt === 'number' ? { endedAt } : {}),
      ...(typeof durationMs === 'number' ? { durationMs } : {}),
      ...(typeof detail === 'string' ? { detail } : {}),
      ...(policyDecision === 'allow' || policyDecision === 'deny' || policyDecision === 'ask'
        ? { policyDecision }
        : {}),
      ...(parsedSkill ? { skill: parsedSkill } : {}),
    });
  }

  return events;
}

function toMessage(row: MessageRow): ChatMessage {
  const meta = parseMeta(row.meta);
  const agentId = typeof meta.agentId === 'string' ? meta.agentId : null;

  return {
    id: row.id,
    role: row.role === 'assistant' ? 'assistant' : 'user',
    content: row.content,
    traces: parseTraces(row.meta),
    artifacts: parseArtifacts(row.meta),
    attachments: parseAttachments(row.meta),
    toolEvents: parseToolEvents(row.meta),
    buddy: parseBuddyMeta(row.meta),
    agentId,
    agentTaskId: typeof meta.agentTaskId === 'string' ? meta.agentTaskId : null,
    agentStatus: typeof meta.agentStatus === 'string' ? meta.agentStatus : null,
    agentVerified: typeof meta.agentVerified === 'boolean' ? meta.agentVerified : null,
    interrupted: meta.interrupted === true,
    verification: parseAgentVerification(row.meta),
    turnKey: typeof meta.turnKey === 'string' ? meta.turnKey : undefined,
    feedback:
      meta.feedback === 'like' || meta.feedback === 'dislike' ? meta.feedback : undefined,
    kind:
      meta.kind === 'welcome' ||
      meta.kind === 'brief' ||
      meta.kind === 'alert' ||
      meta.kind === 'plugin_post'
        ? meta.kind
        : undefined,
    pluginId:
      typeof meta.pluginId === 'string' ? meta.pluginId.slice(0, 120) : undefined,
    pluginPost: parsePluginPostMeta(row.meta),
    statusOverview: parseStatusOverviewMeta(row.meta),
    welcome: parseWelcomeMeta(row.meta),
    expectsReply: meta.expectsReply === true,
    aiGenerated: meta.aiGenerated === true,
    createdAt: row.created_at,
  };
}

function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    messageCount: row.message_count,
    agentId: row.agent_id,
    channelId: row.channel_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function cleanTitle(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 80);
}

function buildBuddyMeta(buddy: ChatBuddyMeta | undefined): ChatBuddyMeta | undefined {
  if (!buddy) {
    return undefined;
  }

  return {
    source: buddy.source,
    ...(typeof buddy.offline === 'boolean' ? { offline: buddy.offline } : {}),
    ...(buddy.asked === true ? { asked: true } : {}),
    ...(typeof buddy.speciesId === 'string' ? { speciesId: buddy.speciesId } : {}),
    ...(typeof buddy.formId === 'string' ? { formId: buddy.formId } : {}),
  };
}

function buildMessageMeta(
  traces: string[],
  artifacts: ArtifactRef[],
  extra: ChatMessageMeta
): string | null {
  const metaPayload: ChatMessageMeta = {};

  if (traces.length > 0) {
    metaPayload.traces = traces;
  }

  if (artifacts.length > 0) {
    metaPayload.artifacts = artifacts;
  }

  if (extra.attachments && extra.attachments.length > 0) {
    metaPayload.attachments = extra.attachments;
  }

  if (extra.toolEvents && extra.toolEvents.length > 0) {
    metaPayload.toolEvents = extra.toolEvents;
  }

  const buddy = buildBuddyMeta(extra.buddy);

  if (buddy) {
    metaPayload.buddy = buddy;
  }

  if (extra.agentTaskId) {
    metaPayload.agentTaskId = extra.agentTaskId;
  }

  if (extra.agentStatus) {
    metaPayload.agentStatus = extra.agentStatus;
  }

  if (typeof extra.agentVerified === 'boolean') {
    metaPayload.agentVerified = extra.agentVerified;
  }

  if (extra.interrupted === true) {
    metaPayload.interrupted = true;
  }

  if (extra.verification) {
    metaPayload.verification = extra.verification;
  }

  if (extra.turnKey) {
    metaPayload.turnKey = extra.turnKey;
  }

  if (extra.feedback === 'like' || extra.feedback === 'dislike') {
    metaPayload.feedback = extra.feedback;
  }

  if (extra.kind === 'welcome' && extra.welcome) {
    metaPayload.kind = 'welcome';
    metaPayload.welcome = {
      trigger: extra.welcome.trigger,
      starters: extra.welcome.starters
        .map((starter) => starter.trim())
        .filter(Boolean)
        .slice(0, 3),
    };
  } else if (extra.kind === 'brief' || extra.kind === 'alert') {
    metaPayload.kind = extra.kind;
  } else if (
    extra.kind === 'plugin_post' &&
    extra.pluginId &&
    extra.pluginPost
  ) {
    const title = extra.pluginPost.title.trim().slice(0, 120);

    if (title) {
      metaPayload.kind = 'plugin_post';
      metaPayload.pluginId = extra.pluginId.slice(0, 120);
      metaPayload.pluginPost = {
        title,
        url:
          typeof extra.pluginPost.url === 'string' &&
          extra.pluginPost.url.startsWith('/plugin/') &&
          extra.pluginPost.url.length <= 300
            ? extra.pluginPost.url
            : null,
      };
    }
  }

  if (extra.statusOverview) {
    const statusOverview = normalizeStatusOverviewMeta(extra.statusOverview);

    if (statusOverview) {
      metaPayload.statusOverview = statusOverview;
    }
  }

  if (extra.expectsReply === true) {
    metaPayload.expectsReply = true;
  }

  if (extra.aiGenerated === true) {
    metaPayload.aiGenerated = true;
  }

  const agentId = extra.agentId ?? undefined;

  if (agentId) {
    metaPayload.agentId = agentId;
  }

  return Object.keys(metaPayload).length > 0 ? JSON.stringify(metaPayload) : null;
}

/** Escapes LIKE metacharacters so user text cannot widen a search. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function searchTerms(query: string): string[] {
  return query.replace(/\s+/g, ' ').trim().slice(0, 80).split(' ').filter(Boolean).slice(0, 4);
}

export function createSqliteChatStore(db: SQLiteDatabase): ChatStore {
  async function getConversation(
    userId: number,
    conversationId: number
  ): Promise<Conversation | null> {
    const row = await db.getFirstAsync<ConversationRow>(
      `${CONVERSATION_SELECT} WHERE c.id = ? AND c.user_id = ?`,
      conversationId,
      userId
    );

    return row ? toConversation(row) : null;
  }

  return {
    async listConversations(
      userId,
      limit = 50,
      agentId = undefined,
      options = {}
    ) {
      const scoped = agentId === undefined || agentId === null;
      const conditions = [
        'c.user_id = ?',
        scoped ? '' : 'c.agent_id = ?',
        options.excludeChannels ? 'c.channel_id IS NULL' : '',
      ].filter(Boolean);
      const params: (number | string)[] = scoped ? [userId] : [userId, agentId];

      const rows = await db.getAllAsync<ConversationRow>(
        `${CONVERSATION_SELECT}
         WHERE ${conditions.join(' AND ')}
         ORDER BY c.updated_at DESC, c.id DESC
         LIMIT ?`,
        ...params,
        Math.min(Math.max(limit, 1), 100)
      );

      return rows.map(toConversation);
    },

    getConversation,

    async createConversation(userId, title = 'New chat', agentId = null) {
      const now = Date.now();
      const clean = cleanTitle(title) || 'New chat';
      const cleanAgentId = typeof agentId === 'string' && agentId.trim() ? agentId.trim() : null;

      const result = await db.runAsync(
        `INSERT INTO conversations (user_id, title, agent_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        userId,
        clean,
        cleanAgentId,
        now,
        now
      );

      return {
        id: result.lastInsertRowId,
        userId,
        title: clean,
        messageCount: 0,
        agentId: cleanAgentId,
        channelId: null,
        createdAt: now,
        updatedAt: now,
      };
    },

    async renameConversation(userId, conversationId, title) {
      const clean = cleanTitle(title) || 'New chat';

      await db.runAsync(
        `UPDATE conversations SET title = ? WHERE id = ? AND user_id = ?`,
        clean,
        conversationId,
        userId
      );

      const updated = await getConversation(userId, conversationId);

      if (!updated) {
        throw new Error('Conversation not found.');
      }

      return updated;
    },

    async listMessages(userId, conversationId, limit = 100, options = {}) {
      const beforeId =
        typeof options.beforeId === 'number' && Number.isFinite(options.beforeId)
          ? Math.trunc(options.beforeId)
          : null;
      const rows = await db.getAllAsync<MessageRow>(
        `SELECT id, role, content, meta, created_at
         FROM (
           SELECT id, role, content, meta, created_at
           FROM messages
           WHERE user_id = ? AND conversation_id = ?
             AND (? IS NULL OR id < ?)
           ORDER BY id DESC
           LIMIT ?
         )
         ORDER BY id ASC`,
        userId,
        conversationId,
        beforeId,
        beforeId,
        Math.min(Math.max(limit, 1), 300)
      );

      return rows.map(toMessage);
    },

    async conversationUsage(userId, conversationId) {
      const row = await db.getFirstAsync<{ messages: number; bytes: number }>(
        `SELECT COUNT(*) AS messages,
                COALESCE(SUM(LENGTH(content) + LENGTH(COALESCE(meta, ''))), 0) AS bytes
         FROM messages
         WHERE user_id = ? AND conversation_id = ?`,
        userId,
        conversationId
      );

      return { messages: row?.messages ?? 0, bytes: row?.bytes ?? 0 };
    },

    async searchMessages(userId, conversationId, query, limit = 20) {
      const terms = searchTerms(query);
      if (terms.length === 0) return [];

      const conditions = terms.map(() => `content LIKE ? ESCAPE '\\'`).join(' AND ');
      const patterns = terms.map((term) => `%${escapeLikePattern(term)}%`);
      const rows = await db.getAllAsync<MessageRow>(
        `SELECT id, role, content, meta, created_at
         FROM messages
         WHERE user_id = ? AND conversation_id = ? AND ${conditions}
         ORDER BY id DESC
         LIMIT ?`,
        userId,
        conversationId,
        ...patterns,
        Math.min(Math.max(limit, 1), 20)
      );

      return rows.map(toMessage);
    },

    async searchAllMessages(userId, query, limit = 30) {
      const match = buildFtsQuery(query);

      if (!match) {
        return [];
      }

      const clampedLimit = Math.min(Math.max(Math.trunc(limit), 1), 50);
      const rows = await db.getAllAsync<
        MessageRow & { conversation_id: number; conversation_title: string }
      >(
        `SELECT m.id, m.role, m.content, m.meta, m.created_at,
                m.conversation_id, c.title AS conversation_title
         FROM messages_fts
         JOIN messages m ON m.id = messages_fts.rowid
         JOIN conversations c ON c.id = m.conversation_id AND c.user_id = m.user_id
         WHERE messages_fts MATCH ?
           AND m.user_id = ?
         ORDER BY bm25(messages_fts), m.id DESC
         LIMIT ?`,
        match,
        userId,
        clampedLimit
      );

      return rows.map((row) => ({
        conversationId: row.conversation_id,
        conversationTitle: row.conversation_title,
        message: toMessage(row),
      }));
    },

    async addMessage(
      userId,
      conversationId,
      role,
      content,
      traces = [],
      artifacts = [],
      extra: ChatMessageMeta = {}
    ) {
      const conversation = await getConversation(userId, conversationId);

      if (!conversation) {
        throw new Error('Conversation not found.');
      }

      const createdAt = Date.now();
      const agentId = extra.agentId ?? conversation.agentId;
      const meta = buildMessageMeta(traces, artifacts, {
        ...extra,
        agentId: agentId ?? null,
      });
      const nextTitle = role === 'user' ? cleanTitle(content) : '';
      const turnKey = extra.turnKey?.trim() || null;

      const saved = await runInTransaction(db, async () => {
        const inserted = await db.runAsync(
          `INSERT OR IGNORE INTO messages
             (user_id, conversation_id, role, content, meta, created_at, turn_key)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          userId,
          conversationId,
          role,
          content,
          meta,
          createdAt,
          turnKey
        );

        // A retried save for the same turn returns the row that already won.
        if (inserted.changes === 0 && turnKey) {
          const existing = await db.getFirstAsync<MessageRow>(
            `SELECT id, role, content, meta, created_at
             FROM messages
             WHERE user_id = ? AND conversation_id = ? AND role = ? AND turn_key = ?`,
            userId,
            conversationId,
            role,
            turnKey
          );
          return existing ? toMessage(existing) : null;
        }

        await db.runAsync(
          `UPDATE conversations
           SET title = CASE
                 WHEN title = 'New chat' AND ? <> '' THEN ?
                 ELSE title
               END,
               updated_at = ?
           WHERE id = ? AND user_id = ?`,
          nextTitle,
          nextTitle,
          createdAt,
          conversationId,
          userId
        );

        const row = await db.getFirstAsync<MessageRow>(
          `SELECT id, role, content, meta, created_at
           FROM messages
           WHERE id = ?`,
          inserted.lastInsertRowId
        );

        return row ? toMessage(row) : null;
      });

      if (!saved) {
        throw new Error('The message could not be saved.');
      }

      // Observation and progression are best effort; chat persistence above is
      // already committed and is never retried or altered by Buddy.
      if (role === 'user') {
        const messageKey = String(saved.id);
        void rewardChatMessage(db, userId, messageKey, createdAt).catch((err) => {
          console.warn('Buddy chat reward failed', err);
        });
      }

      return saved;
    },

    async updateMessage(
      userId,
      conversationId,
      messageId,
      content,
      traces = [],
      artifacts = [],
      extra: ChatMessageMeta = {}
    ) {
      const conversation = await getConversation(userId, conversationId);

      if (!conversation) {
        throw new Error('Conversation not found.');
      }

      const existing = await db.getFirstAsync<MessageRow>(
        `SELECT id, role, content, meta, created_at
         FROM messages
         WHERE id = ? AND user_id = ? AND conversation_id = ?`,
        messageId,
        userId,
        conversationId
      );

      if (!existing || existing.role !== 'assistant') {
        return null;
      }

      const agentId = extra.agentId ?? conversation.agentId;
      const meta = buildMessageMeta(traces, artifacts, {
        ...extra,
        agentId: agentId ?? null,
      });

      await runInTransaction(db, async () => {
        await db.runAsync(
          `UPDATE messages
           SET content = ?, meta = ?, turn_key = ?
           WHERE id = ? AND user_id = ? AND conversation_id = ?`,
          content,
          meta,
          extra.turnKey?.trim() || null,
          messageId,
          userId,
          conversationId
        );

        await db.runAsync(
          `UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?`,
          Date.now(),
          conversationId,
          userId
        );
      });

      const updated = await db.getFirstAsync<MessageRow>(
        `SELECT id, role, content, meta, created_at
         FROM messages
         WHERE id = ? AND user_id = ? AND conversation_id = ?`,
        messageId,
        userId,
        conversationId
      );

      return updated ? toMessage(updated) : null;
    },

    async setMessageFeedback(userId, conversationId, messageId, feedback) {
      const existing = await db.getFirstAsync<MessageRow>(
        `SELECT id, role, content, meta, created_at
         FROM messages
         WHERE id = ? AND user_id = ? AND conversation_id = ? AND role = 'assistant'`,
        messageId,
        userId,
        conversationId
      );

      if (!existing) {
        return null;
      }

      const meta = parseMeta(existing.meta);

      if (feedback === 'like' || feedback === 'dislike') {
        meta.feedback = feedback;
      } else {
        delete meta.feedback;
      }

      await db.runAsync(
        `UPDATE messages SET meta = ? WHERE id = ? AND user_id = ? AND conversation_id = ?`,
        Object.keys(meta).length > 0 ? JSON.stringify(meta) : null,
        messageId,
        userId,
        conversationId
      );

      const updated = await db.getFirstAsync<MessageRow>(
        `SELECT id, role, content, meta, created_at
         FROM messages
         WHERE id = ? AND user_id = ? AND conversation_id = ?`,
        messageId,
        userId,
        conversationId
      );

      return updated ? toMessage(updated) : null;
    },

    async deleteConversation(userId, conversationId) {
      await db.runAsync(
        'DELETE FROM messages WHERE user_id = ? AND conversation_id = ?',
        userId,
        conversationId
      );
      await db.runAsync(
        'DELETE FROM conversations WHERE id = ? AND user_id = ?',
        conversationId,
        userId
      );
    },

    async clearAllChat(userId) {
      await db.runAsync('DELETE FROM messages WHERE user_id = ?', userId);
      await db.runAsync('DELETE FROM conversations WHERE user_id = ?', userId);
    },
  };
}
