import type { ChatMessage } from '@/engine/chat/chat';

/** Merges pages by id, keeps chronological order and never duplicates. */
export function mergeMessagePages(
  current: readonly ChatMessage[],
  incoming: readonly ChatMessage[]
): ChatMessage[] {
  const byId = new Map<number, ChatMessage>();

  for (const message of current) byId.set(message.id, message);
  for (const message of incoming) byId.set(message.id, message);

  return [...byId.values()].sort((left, right) => left.id - right.id);
}
