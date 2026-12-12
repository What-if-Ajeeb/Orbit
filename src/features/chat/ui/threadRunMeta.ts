import type { ChatMessage } from '@/engine/chat/chat-store';

import { groupMessages, runPosition, type RunPosition } from './messageGrouping';
import { needsSeparator } from './messageTime';

export type ThreadMeta = {
  /** Corner geometry inside a same-sender run. */
  runPosition: RunPosition;
  /** Show the centered time separator above this message. */
  showTimeSeparator: boolean;
};

/**
 * One pass over the thread: groups runs and decides where time anchors go.
 * Pure and index-aligned with the input, so the list can memoize it.
 */
export function buildThreadMeta(messages: readonly ChatMessage[]): ThreadMeta[] {
  const meta: ThreadMeta[] = [];
  let previous: ChatMessage | null = null;

  for (const run of groupMessages(messages)) {
    run.messages.forEach((message, index) => {
      meta.push({
        runPosition: runPosition(index, run.messages.length),
        showTimeSeparator: needsSeparator(previous, message),
      });
      previous = message;
    });
  }

  return meta;
}
