export const CHANNEL_NAME_MAX_LENGTH = 40;
export const MAX_CHANNELS = 20;
export const CHANNEL_PLUGIN_ID_MAX_LENGTH = 120;

/**
 * A channel is a persistent, named conversation. `pluginId` is only a label
 * and icon source today; the agent tool registry is not scoped per channel.
 */
export type Channel = {
  id: string;
  userId: number;
  name: string;
  pluginId: string | null;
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
  pluginId?: string | null;
};

export type ChannelConversation = {
  channel: Channel;
  conversationId: number;
};

export type ChannelErrorCode =
  | 'invalid-name'
  | 'name-taken'
  | 'limit-reached'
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

export function normalizeChannelPluginId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed ? trimmed.slice(0, CHANNEL_PLUGIN_ID_MAX_LENGTH) : null;
}

export function channelNameKey(value: string): string {
  return normalizeChannelName(value).toLocaleLowerCase();
}
