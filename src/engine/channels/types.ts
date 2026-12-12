export const CHANNEL_NAME_MAX_LENGTH = 40;
export const CHANNEL_PURPOSE_MAX_LENGTH = 300;
export const MAX_CHANNELS = 20;
export const CHANNEL_PLUGIN_ID_MAX_LENGTH = 120;

/** Sets share the channel name rules; the cap is separate from MAX_CHANNELS. */
export const CHANNEL_SET_NAME_MAX_LENGTH = CHANNEL_NAME_MAX_LENGTH;
export const MAX_SETS = 12;
/** The all-channels view is implicit, so a stored set may never take its name. */
export const RESERVED_CHANNEL_SET_NAME = 'Everything';

/**
 * Icons a channel can pick. The list is an allowlist of Ionicons keys so a
 * stored value can never render as a blank glyph after an icon-set change.
 */
export const CHANNEL_ICON_KEYS = [
  'chatbubbles-outline',
  'briefcase-outline',
  'code-slash-outline',
  'book-outline',
  'bulb-outline',
  'flask-outline',
  'heart-outline',
  'home-outline',
  'leaf-outline',
  'megaphone-outline',
  'musical-notes-outline',
  'pencil-outline',
  'planet-outline',
  'rocket-outline',
  'school-outline',
  'sparkles-outline',
  'terminal-outline',
  'trophy-outline',
  'wallet-outline',
  'camera-outline',
  'color-palette-outline',
  'map-outline',
  'people-outline',
  'stats-chart-outline',
] as const;

export type ChannelIcon = (typeof CHANNEL_ICON_KEYS)[number];

const CHANNEL_ICON_SET: ReadonlySet<string> = new Set(CHANNEL_ICON_KEYS);

/**
 * A channel is a persistent, named conversation. `pluginId` labels the
 * channel and may scope which plugin tools a turn may use; it never grants
 * permissions by itself.
 */
export type Channel = {
  id: string;
  userId: number;
  name: string;
  icon: ChannelIcon | null;
  /** Bounded, user-written background for the channel. Never an instruction. */
  purpose: string | null;
  pluginId: string | null;
  /** Grouping set, or null when the channel is ungrouped. */
  setId: string | null;
  /** Agent that answers this channel. Null means the Master Agent. */
  ownerAgentId: string | null;
  /** Strict channel tool scope: bound plugin tools + core set only. */
  onlyBoundPluginTools: boolean;
  position: number;
  muted: boolean;
  lastReadAt: number | null;
  archivedAt: number | null;
  createdAt: number;
  conversationId: number | null;
  unread: boolean;
};

export type ChannelInput = {
  name: string;
  icon?: string | null;
  purpose?: string | null;
  pluginId?: string | null;
  /** Owning specialist agent id; null/unknown/`master` stores Master (null). */
  ownerAgentId?: string | null;
  onlyBoundPluginTools?: boolean | null;
};

/**
 * Partial edit used by the channel sheet. Omitted fields keep their stored
 * value; an explicit null clears the icon, purpose, plugin label, owner or set
 * membership.
 */
export type ChannelUpdateInput = {
  name?: string;
  icon?: string | null;
  purpose?: string | null;
  pluginId?: string | null;
  ownerAgentId?: string | null;
  onlyBoundPluginTools?: boolean | null;
  /** Grouping set the user owns, or null to move the channel to ungrouped. */
  setId?: string | null;
};

/**
 * A named, ordered group of channels. "Everything" is never stored as a set:
 * it is the reserved ungrouped view over all channels.
 */
export type ChannelSet = {
  id: string;
  userId: number;
  name: string;
  icon: ChannelIcon | null;
  position: number;
  createdAt: number;
  archivedAt: number | null;
};

export type ChannelSetInput = {
  name: string;
  icon?: string | null;
};

export type ChannelConversation = {
  channel: Channel;
  conversationId: number;
};

/**
 * Stored one-line digest for a channel. Counts only — never message bodies,
 * tool arguments or results. `source` is always `'system'` until an approved
 * AI summary mode exists.
 */
export type ChannelStatus = {
  channelId: string;
  userId: number;
  summary: string;
  openItems: number;
  pendingApprovals: number;
  awaitingReply: number;
  unread: number;
  lastActivityAt: number | null;
  updatedAt: number;
  source: 'system' | 'ai';
};

export type ChannelErrorCode =
  | 'invalid-name'
  | 'name-taken'
  | 'reserved-name'
  | 'limit-reached'
  | 'set-limit-reached'
  | 'already-channel'
  | 'not-found';

export class ChannelError extends Error {
  readonly code: ChannelErrorCode;

  constructor(code: ChannelErrorCode, message: string) {
    super(message);
    this.name = 'ChannelError';
    this.code = code;
  }
}

/** Pure helpers keep validation identical between the UI and SQLite. */
export function normalizeChannelName(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

export function isValidChannelName(value: string): boolean {
  const normalized = normalizeChannelName(value);

  return normalized.length >= 1 && normalized.length <= CHANNEL_NAME_MAX_LENGTH;
}

/** Trims a generated name to the column limit without splitting a surrogate pair. */
export function fitChannelName(value: string): string {
  const normalized = normalizeChannelName(value);
  const characters = Array.from(normalized);

  return characters.slice(0, CHANNEL_NAME_MAX_LENGTH).join('').trim();
}

/** Unknown or missing keys become null so the UI can use its fallback icon. */
export function normalizeChannelIcon(value: unknown): ChannelIcon | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return CHANNEL_ICON_SET.has(trimmed) ? (trimmed as ChannelIcon) : null;
}

/** Trims and bounds the purpose without splitting a surrogate pair. */
export function normalizeChannelPurpose(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return null;
  }

  const bounded = Array.from(trimmed)
    .slice(0, CHANNEL_PURPOSE_MAX_LENGTH)
    .join('')
    .trimEnd();

  return bounded || null;
}

export function normalizeChannelPluginId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed ? trimmed.slice(0, CHANNEL_PLUGIN_ID_MAX_LENGTH) : null;
}

/** Only an explicit true / stored 1 enables strict bound-plugin tool scope. */
export function normalizeChannelOnlyBoundPluginTools(value: unknown): boolean {
  return value === true || value === 1;
}

/**
 * Specialist agents that may own a channel. Keep in sync with
 * `SPECIALIST_AGENTS` in `../permissions/agents`; the Master Agent is
 * represented by null, never by its id.
 */
export const CHANNEL_OWNER_AGENT_IDS = [
  'developer',
  'research',
  'operations',
  'browser',
  'writer',
] as const;

export function isChannelOwnerAgentId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (CHANNEL_OWNER_AGENT_IDS as readonly string[]).includes(value)
  );
}

/**
 * Unknown, empty and `master` owners all normalize to null (Master owns the
 * channel). Anything else is kept only when it names a known specialist.
 */
export function normalizeChannelOwnerAgentId(value: unknown): string | null {
  return isChannelOwnerAgentId(value) ? value : null;
}

export function channelNameKey(value: string): string {
  return normalizeChannelName(value).toLocaleLowerCase();
}

/** Sets follow the channel name rules: trimmed, 1-40 characters. */
export function normalizeSetName(value: string): string {
  return normalizeChannelName(value);
}

export function isValidSetName(value: string): boolean {
  return isValidChannelName(value);
}

/** "Everything" names the implicit all-channels view, never a stored set. */
export function isReservedSetName(value: string): boolean {
  return channelNameKey(value) === channelNameKey(RESERVED_CHANNEL_SET_NAME);
}
