import { describe, expect, it } from 'vitest';

import {
  CHANNEL_DIGEST_SUMMARY_MAX,
  buildChannelDigest,
  type ChannelDigestFacts,
} from '@/engine/channels/digest';

function facts(overrides: Partial<ChannelDigestFacts> = {}): ChannelDigestFacts {
  return {
    openTasks: 0,
    pendingApprovals: 0,
    awaitingReply: 0,
    unread: 0,
    lastActivityAt: null,
    ...overrides,
  };
}

describe('buildChannelDigest', () => {
  it('joins nonzero parts in a stable order', () => {
    expect(
      buildChannelDigest(facts({ openTasks: 2, pendingApprovals: 1, unread: 3 }))
    ).toMatchObject({
      summary: '2 open tasks, 1 approval waiting, 3 unread',
      openItems: 2,
      pendingApprovals: 1,
      awaitingReply: 0,
      unread: 3,
      source: 'system',
    });
  });

  it('says nothing pending when every count is zero', () => {
    expect(buildChannelDigest(facts()).summary).toBe('Nothing pending');
  });

  it('uses singular forms for one', () => {
    expect(
      buildChannelDigest(
        facts({ openTasks: 1, pendingApprovals: 1, awaitingReply: 1, unread: 1 })
      ).summary
    ).toBe('1 open task, 1 approval waiting, 1 awaiting your reply, 1 unread');
  });

  it('omits zero parts instead of inventing items', () => {
    expect(buildChannelDigest(facts({ awaitingReply: 2 })).summary).toBe(
      '2 awaiting your reply'
    );
  });

  it('sanitizes invalid counts and keeps timestamps bounded', () => {
    const digest = buildChannelDigest(
      facts({
        openTasks: -4,
        pendingApprovals: Number.NaN,
        unread: 2.9,
        lastActivityAt: 12345,
      })
    );

    expect(digest.openItems).toBe(0);
    expect(digest.pendingApprovals).toBe(0);
    expect(digest.unread).toBe(2);
    expect(digest.lastActivityAt).toBe(12345);
    expect(buildChannelDigest(facts({ lastActivityAt: -1 })).lastActivityAt).toBeNull();
  });

  it('never exceeds the summary ceiling', () => {
    const digest = buildChannelDigest(
      facts({ openTasks: 1e20, pendingApprovals: 1e20, awaitingReply: 1e20, unread: 1e20 })
    );

    expect(digest.summary.length).toBeLessThanOrEqual(CHANNEL_DIGEST_SUMMARY_MAX);
  });
});
