import { describe, expect, it } from 'vitest';

import type { Channel } from '@/engine/channels';

import {
  lastUsedChannelForSet,
  scopeChatHref,
  scopeKey,
} from './scopeNavigation';

function channel(overrides: Partial<Channel> = {}): Channel {
  return {
    id: 'ch_1',
    userId: 1,
    name: 'Design',
    icon: null,
    purpose: null,
    pluginId: null,
    setId: null,
    ownerAgentId: null,
    onlyBoundPluginTools: false,
    position: 0,
    muted: false,
    lastReadAt: null,
    archivedAt: null,
    createdAt: 1,
    conversationId: null,
    unread: false,
    ...overrides,
  };
}

describe('scopeKey', () => {
  it('is stable per scope value', () => {
    expect(scopeKey({ kind: 'everything' })).toBe('everything');
    expect(scopeKey({ kind: 'set', setId: 's1' })).toBe('set:s1');
    expect(scopeKey({ kind: 'channel', channelId: 'c1' })).toBe('channel:c1');
  });
});

describe('lastUsedChannelForSet', () => {
  it('picks the most recently read channel in the set', () => {
    const channels = [
      channel({ id: 'old', setId: 's1', lastReadAt: 10, position: 0 }),
      channel({ id: 'recent', setId: 's1', lastReadAt: 50, position: 1 }),
      channel({ id: 'other-set', setId: 's2', lastReadAt: 99 }),
      channel({ id: 'archived', setId: 's1', lastReadAt: 100, archivedAt: 5 }),
    ];

    expect(lastUsedChannelForSet(channels, 's1')?.id).toBe('recent');
  });

  it('falls back to stored order when nothing was read', () => {
    const channels = [
      channel({ id: 'second', setId: 's1', position: 2 }),
      channel({ id: 'first', setId: 's1', position: 1 }),
    ];

    expect(lastUsedChannelForSet(channels, 's1')?.id).toBe('first');
  });

  it('returns null for an empty or unknown set', () => {
    expect(lastUsedChannelForSet([], 's1')).toBeNull();
    expect(lastUsedChannelForSet([channel({ setId: 's2' })], 's1')).toBeNull();
  });
});

describe('scopeChatHref', () => {
  it('points Everything at the Main thread', () => {
    expect(scopeChatHref({ kind: 'everything' }, [])).toBe('/chat');
  });

  it('points a channel at its own thread', () => {
    expect(scopeChatHref({ kind: 'channel', channelId: 'ch 1' }, [])).toBe(
      '/channels/ch%201'
    );
  });

  it('points a set at its last-used channel thread', () => {
    const channels = [
      channel({ id: 'a', setId: 's1', lastReadAt: 1 }),
      channel({ id: 'b', setId: 's1', lastReadAt: 2 }),
    ];

    expect(scopeChatHref({ kind: 'set', setId: 's1' }, channels)).toBe('/channels/b');
  });

  it('has no target for a set without channels', () => {
    expect(scopeChatHref({ kind: 'set', setId: 's1' }, [])).toBeNull();
  });
});
