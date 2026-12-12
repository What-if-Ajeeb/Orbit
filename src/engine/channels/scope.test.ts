import { describe, expect, it } from 'vitest';

import {
  EVERYTHING_SCOPE,
  buildConversationScopeFilter,
  normalizeScope,
  scopeEquals,
} from '@/engine/channels/scope';

describe('scope values', () => {
  it('normalizes untrusted values to a complete scope or Everything', () => {
    expect(normalizeScope(null)).toBe(EVERYTHING_SCOPE);
    expect(normalizeScope('set:1')).toBe(EVERYTHING_SCOPE);
    expect(normalizeScope({ kind: 'set' })).toEqual(EVERYTHING_SCOPE);
    expect(normalizeScope({ kind: 'set', setId: '   ' })).toEqual(EVERYTHING_SCOPE);
    expect(normalizeScope({ kind: 'set', setId: ' cs_1 ' })).toEqual({
      kind: 'set',
      setId: 'cs_1',
    });
    expect(normalizeScope({ kind: 'channel', channelId: 'ch_1' })).toEqual({
      kind: 'channel',
      channelId: 'ch_1',
    });
    expect(normalizeScope({ kind: 'channel', channelId: 42 })).toEqual(
      EVERYTHING_SCOPE
    );
    expect(normalizeScope({ kind: 'other', setId: 'cs_1' })).toEqual(
      EVERYTHING_SCOPE
    );
  });

  it('compares scopes by kind and id', () => {
    expect(scopeEquals(EVERYTHING_SCOPE, { kind: 'everything' })).toBe(true);
    expect(
      scopeEquals({ kind: 'set', setId: 'a' }, { kind: 'set', setId: 'a' })
    ).toBe(true);
    expect(
      scopeEquals({ kind: 'set', setId: 'a' }, { kind: 'set', setId: 'b' })
    ).toBe(false);
    expect(
      scopeEquals({ kind: 'set', setId: 'a' }, { kind: 'channel', channelId: 'a' })
    ).toBe(false);
  });
});

describe('buildConversationScopeFilter', () => {
  it('adds no SQL for Everything so existing queries keep their behavior', () => {
    expect(buildConversationScopeFilter(EVERYTHING_SCOPE, 't.conversation_id')).toEqual({
      clause: '',
      params: [],
    });
  });

  it('matches set scope through the conversation channel', () => {
    const filter = buildConversationScopeFilter(
      { kind: 'set', setId: 'cs_1' },
      't.conversation_id'
    );

    expect(filter.clause).toContain('FROM conversations scope_conversation');
    expect(filter.clause).toContain(
      'INNER JOIN channels scope_channel\n          ON scope_channel.id = scope_conversation.channel_id'
    );
    expect(filter.clause).toContain('scope_conversation.id = t.conversation_id');
    expect(filter.clause).toContain('scope_channel.set_id = ?');
    expect(filter.params).toEqual(['cs_1']);
  });

  it('matches channel scope by the conversation channel id', () => {
    const filter = buildConversationScopeFilter(
      { kind: 'channel', channelId: 'ch_1' },
      'a.conversation_id'
    );

    expect(filter.clause).toContain('scope_conversation.id = a.conversation_id');
    expect(filter.clause).toContain('scope_conversation.channel_id = ?');
    expect(filter.params).toEqual(['ch_1']);
  });

  it('rejects column references that could inject SQL', () => {
    expect(() =>
      buildConversationScopeFilter(EVERYTHING_SCOPE, 't.conversation_id; DROP TABLE users')
    ).toThrow(/Unsafe conversation column/);
  });
});
