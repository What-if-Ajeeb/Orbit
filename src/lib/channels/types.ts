export const CHANNEL_NAME_MAX_LENGTH = 40;
export const CHANNEL_PURPOSE_MAX_LENGTH = 300;
export const MAX_CHANNELS = 20;
export const CHANNEL_PLUGIN_ID_MAX_LENGTH = 120;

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
  onlyBoundPluginTools?: boolean | null;
};

/**
 * Partial edit used by the channel sheet. Omitted fields keep their stored
 * value; an explicit null clears the icon, purpose, or plugin label.
 */
export type ChannelUpdateInput = {
  name?: string;
  icon?: string | null;
  purpose?: string | null;
  pluginId?: string | null;
  onlyBoundPluginTools?: boolean | null;
};

export type ChannelConversation = {
  channel: Channel;
  conversationId: number;
};

export type ChannelErrorCode =
  | 'invalid-name'
  | 'name-taken'
  | 'limit-reached'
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

export function channelNameKey(value: string): string {
  return normalizeChannelName(value).toLocaleLowerCase();
}
