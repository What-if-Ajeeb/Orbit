import type { ChatMessage } from '@/engine/chat/chat-store';

export type MessageSender = 'user' | 'assistant' | 'other';

export type MessageRun = {
  key: string;
  sender: MessageSender;
  messages: ChatMessage[];
};

/** Consecutive messages from one sender inside this window form a run. */
export const RUN_GAP_MS = 2 * 60 * 1000;

export function senderOf(message: Pick<ChatMessage, 'role'>): MessageSender {
  if (message.role === 'user') return 'user';
  if (message.role === 'assistant') return 'assistant';
  return 'other';
}

/**
 * A synthetic row (for example the welcome message) may carry no real time.
 * Such a message is "unknown time": it never gets a date and never splits a run.
 */
export function hasKnownTime(message: Pick<ChatMessage, 'createdAt'>): boolean {
  return Number.isFinite(message.createdAt) && message.createdAt > 0;
}

function sameRun(previous: ChatMessage, next: ChatMessage): boolean {
  if (senderOf(previous) !== senderOf(next)) {
    return false;
  }

  if (!hasKnownTime(previous) || !hasKnownTime(next)) {
    // Unknown time: group by sender only, in order.
    return true;
  }

  return next.createdAt - previous.createdAt <= RUN_GAP_MS;
}

/** Groups ordered messages into runs of one sender. */
export function groupMessages(messages: readonly ChatMessage[]): MessageRun[] {
  const runs: MessageRun[] = [];

  for (const message of messages) {
    const current = runs[runs.length - 1];
    const last = current?.messages[current.messages.length - 1];

    if (current && last && sameRun(last, message)) {
      current.messages.push(message);
      continue;
    }

    runs.push({ key: `${senderOf(message)}-${message.id}`, sender: senderOf(message), messages: [message] });
  }

  return runs;
}

export type RunPosition = 'single' | 'first' | 'middle' | 'last';

/** Corner geometry: only the run's outer corners keep the full radius. */
export function runPosition(index: number, length: number): RunPosition {
  if (length <= 1) return 'single';
  if (index === 0) return 'first';
  if (index === length - 1) return 'last';
  return 'middle';
}
