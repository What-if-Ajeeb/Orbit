export type FollowupStatus = 'waiting' | 'replied' | 'overdue' | 'dismissed';

export type FollowupRecord = {
  id: string;
  threadId: string;
  sentMessageId: string;
  recipient: string;
  subject: string;
  sentAt: number;
  lastCheckedAt: number;
  dueAt: number;
  status: FollowupStatus;
  reminderCount: number;
  lastReminderAt: number | null;
};

export type ThreadMessage = {
  id: string;
  internalDate: number | null;
  isSent: boolean;
};

export type SentMessage = {
  id: string;
  threadId: string;
  recipient: string;
  subject: string;
  sentAt: number;
};

export const DEFAULT_FOLLOWUP_AFTER_MS = 3 * 86_400_000;
export const REMINDER_INTERVAL_MS = 86_400_000;

export function trackingId(threadId: string, sentMessageId: string): string {
  return `followup:${threadId}:${sentMessageId}`;
}

/** A reply is a non-SENT message after the tracked sent message. */
export function threadHasReply(
  messages: readonly ThreadMessage[],
  sentMessageId: string
): boolean {
  const index = messages.findIndex((message) => message.id === sentMessageId);

  if (index < 0) {
    return messages.some((message) => !message.isSent);
  }

  return messages.slice(index + 1).some((message) => !message.isSent);
}

export function stageFollowup({
  previous,
  sent,
  messages,
  now,
  followUpAfterMs = DEFAULT_FOLLOWUP_AFTER_MS,
}: {
  previous: FollowupRecord | null;
  sent: SentMessage;
  messages: readonly ThreadMessage[];
  now: number;
  followUpAfterMs?: number;
}): FollowupRecord {
  const id = trackingId(sent.threadId, sent.id);
  const dueAt = previous?.dueAt ?? sent.sentAt + followUpAfterMs;

  if (previous?.status === 'dismissed') {
    return { ...previous, lastCheckedAt: now };
  }

  const replied = threadHasReply(messages, sent.id);
  const status: FollowupStatus = replied ? 'replied' : now >= dueAt ? 'overdue' : 'waiting';

  return {
    id,
    threadId: sent.threadId,
    sentMessageId: sent.id,
    recipient: sent.recipient,
    subject: sent.subject,
    sentAt: sent.sentAt,
    lastCheckedAt: now,
    dueAt,
    status,
    reminderCount: previous?.reminderCount ?? 0,
    lastReminderAt: previous?.lastReminderAt ?? null,
  };
}

/**
 * Returns a reminder only once per cycle. Persist the returned record before
 * reporting success so concurrent callers cannot mint the same cycle twice.
 */
export function dueReminder(
  record: FollowupRecord,
  now: number,
  intervalMs = REMINDER_INTERVAL_MS
): { id: string; record: FollowupRecord } | null {
  if (record.status !== 'overdue') {
    return null;
  }

  if (record.lastReminderAt !== null && now - record.lastReminderAt < intervalMs) {
    return null;
  }

  const cycle = record.reminderCount + 1;

  return {
    id: `${record.id}:reminder:${cycle}`,
    record: {
      ...record,
      reminderCount: cycle,
      lastReminderAt: now,
    },
  };
}
