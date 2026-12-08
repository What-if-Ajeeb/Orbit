import type { ChannelStatus } from '@/engine/channels/types';

/** Hard ceiling for a stored one-line digest summary. */
export const CHANNEL_DIGEST_SUMMARY_MAX = 300;

/** Digest rows older than this are refreshed by the stale sweep. */
export const CHANNEL_DIGEST_STALE_MS = 6 * 60 * 60 * 1000;

/**
 * Real-world facts about one channel, gathered by the store. The builder is
 * pure and deterministic: same facts in, same summary out. Facts are counts
 * and timestamps only — never message bodies, tool arguments or results.
 */
export type ChannelDigestFacts = {
  /** Open user-visible agent tasks started in this channel's conversation. */
  openTasks: number;
  /** Pending task approvals plus agent actions awaiting the user. */
  pendingApprovals: number;
  /** Trailing assistant messages flagged `expectsReply` with no user reply yet. */
  awaitingReply: number;
  /** Assistant activity newer than the channel's read pointer. */
  unread: number;
  lastActivityAt: number | null;
};

export type BuiltChannelDigest = Pick<
  ChannelStatus,
  'summary' | 'openItems' | 'pendingApprovals' | 'awaitingReply' | 'unread' | 'lastActivityAt' | 'source'
>;

function count(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function counted(value: number, singular: string, plural: string): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

/** Builds the stored digest row (minus identity/timestamp) from facts. */
export function buildChannelDigest(facts: ChannelDigestFacts): BuiltChannelDigest {
  const openTasks = count(facts.openTasks);
  const pendingApprovals = count(facts.pendingApprovals);
  const awaitingReply = count(facts.awaitingReply);
  const unread = count(facts.unread);

  const parts: string[] = [];

  if (openTasks > 0) {
    parts.push(counted(openTasks, 'open task', 'open tasks'));
  }

  if (pendingApprovals > 0) {
    parts.push(counted(pendingApprovals, 'approval waiting', 'approvals waiting'));
  }

  if (awaitingReply > 0) {
    parts.push(counted(awaitingReply, 'awaiting your reply', 'awaiting your reply'));
  }

  if (unread > 0) {
    parts.push(counted(unread, 'unread', 'unread'));
  }

  const summary = (parts.join(', ') || 'Nothing pending').slice(
    0,
    CHANNEL_DIGEST_SUMMARY_MAX
  );

  return {
    summary,
    openItems: openTasks,
    pendingApprovals,
    awaitingReply,
    unread,
    lastActivityAt:
      facts.lastActivityAt !== null &&
      Number.isFinite(facts.lastActivityAt) &&
      facts.lastActivityAt > 0
        ? facts.lastActivityAt
        : null,
    source: 'system',
  };
}
