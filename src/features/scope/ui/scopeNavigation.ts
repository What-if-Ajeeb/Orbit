import type { Href } from 'expo-router';

import type { Channel, Scope } from '@/engine/channels';

/** Stable identity for a scope value; navigation effects dedupe on it. */
export function scopeKey(scope: Scope): string {
  if (scope.kind === 'set') {
    return `set:${scope.setId}`;
  }

  if (scope.kind === 'channel') {
    return `channel:${scope.channelId}`;
  }

  return 'everything';
}

/**
 * The channel a set scope opens: the most recently read channel in the set,
 * then the first member by stored order. Archived channels never match.
 */
export function lastUsedChannelForSet(
  channels: readonly Channel[],
  setId: string
): Channel | null {
  const members = channels.filter(
    (channel) => channel.setId === setId && channel.archivedAt === null
  );

  if (members.length === 0) {
    return null;
  }

  return (
    [...members].sort((left, right) => {
      const activity = (right.lastReadAt ?? 0) - (left.lastReadAt ?? 0);

      return activity !== 0 ? activity : left.position - right.position;
    })[0] ?? null
  );
}

/**
 * Route for the chat thread a scope points at. Everything is the continuous
 * Main thread, a channel is its own thread, and a set opens its last-used
 * channel. A set with no channels has no thread to open.
 */
export function scopeChatHref(
  scope: Scope,
  channels: readonly Channel[]
): Href | null {
  if (scope.kind === 'channel') {
    return `/channels/${encodeURIComponent(scope.channelId)}` as Href;
  }

  if (scope.kind === 'set') {
    const channel = lastUsedChannelForSet(channels, scope.setId);

    return channel ? (`/channels/${encodeURIComponent(channel.id)}` as Href) : null;
  }

  return '/chat' as Href;
}
