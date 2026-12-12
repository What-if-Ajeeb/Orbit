/**
 * Global Sets/Scope selection: which slice of the workspace a surface shows.
 * Everything is the implicit all-channels view, a set groups channels, and a
 * channel narrows to one conversation owner.
 */
export type Scope =
  | { kind: 'everything' }
  | { kind: 'set'; setId: string }
  | { kind: 'channel'; channelId: string };

export const EVERYTHING_SCOPE: Scope = { kind: 'everything' };

const SCOPE_ID_MAX_LENGTH = 160;

function cleanScopeId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed && trimmed.length <= SCOPE_ID_MAX_LENGTH ? trimmed : null;
}

/** Unknown kinds and empty ids fall back to Everything, never a partial scope. */
export function normalizeScope(value: unknown): Scope {
  if (!value || typeof value !== 'object') {
    return EVERYTHING_SCOPE;
  }

  const record = value as { kind?: unknown; setId?: unknown; channelId?: unknown };

  if (record.kind === 'set') {
    const setId = cleanScopeId(record.setId);
    return setId ? { kind: 'set', setId } : EVERYTHING_SCOPE;
  }

  if (record.kind === 'channel') {
    const channelId = cleanScopeId(record.channelId);
    return channelId ? { kind: 'channel', channelId } : EVERYTHING_SCOPE;
  }

  return EVERYTHING_SCOPE;
}

export function scopeEquals(left: Scope, right: Scope): boolean {
  if (left.kind !== right.kind) {
    return false;
  }

  if (left.kind === 'set' && right.kind === 'set') {
    return left.setId === right.setId;
  }

  if (left.kind === 'channel' && right.kind === 'channel') {
    return left.channelId === right.channelId;
  }

  return true;
}

export type ScopeSqlFilter = {
  /** Appended after the caller's own WHERE predicates; empty for Everything. */
  clause: string;
  params: string[];
};

const CONVERSATION_COLUMN_PATTERN = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/i;

/**
 * SQL fragment that keeps rows whose conversation belongs to the scope.
 * Everything adds nothing, so existing queries keep their exact behavior.
 * Rows without a conversation never match a set or channel scope.
 *
 * `conversationColumn` is an internal column reference such as
 * `t.conversation_id`; it is validated because it is interpolated into SQL.
 */
export function buildConversationScopeFilter(
  scope: Scope,
  conversationColumn: string
): ScopeSqlFilter {
  if (!CONVERSATION_COLUMN_PATTERN.test(conversationColumn)) {
    throw new Error(`Unsafe conversation column: ${conversationColumn}`);
  }

  const normalized = normalizeScope(scope);

  if (normalized.kind === 'set') {
    return {
      clause: `AND EXISTS (
        SELECT 1 FROM conversations scope_conversation
        INNER JOIN channels scope_channel
          ON scope_channel.id = scope_conversation.channel_id
        WHERE scope_conversation.id = ${conversationColumn}
          AND scope_channel.set_id = ?
      )`,
      params: [normalized.setId],
    };
  }

  if (normalized.kind === 'channel') {
    return {
      clause: `AND EXISTS (
        SELECT 1 FROM conversations scope_conversation
        WHERE scope_conversation.id = ${conversationColumn}
          AND scope_conversation.channel_id = ?
      )`,
      params: [normalized.channelId],
    };
  }

  return { clause: '', params: [] };
}
