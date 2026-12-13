import type { ChatMessage } from '@/engine/chat/chat-store';

/**
 * How one message is laid out in the thread.
 * - `bubble`: a short conversational reply (soft bubble).
 * - `document`: long or structured output (full width, no bubble).
 */
export type MessagePresentation = 'bubble' | 'document';

export const DOCUMENT_LENGTH_THRESHOLD = 600;
export const LONG_LIST_ITEM_THRESHOLD = 6;

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/gm;
const TABLE_DIVIDER = /^\s*\|[\s:|-]+\|\s*$/m;

export function hasCodeBlock(content: string): boolean {
  return /(^|\n)\s*```/.test(content);
}

export function hasMarkdownTable(content: string): boolean {
  return TABLE_DIVIDER.test(content);
}

export function countListItems(content: string): number {
  return (content.match(LIST_ITEM) ?? []).length;
}

type PresentableMessage = Pick<ChatMessage, 'role' | 'content'>;

/**
 * One rule for bubble vs document. While a reply streams the decision is
 * monotonic: once it becomes `document` it stays `document` until the stream
 * ends, so the layout never flips back and forth.
 */
export function presentationFor(
  message: PresentableMessage,
  options: { streaming?: boolean; previous?: MessagePresentation | null } = {}
): MessagePresentation {
  if (message.role !== 'assistant') {
    return 'bubble';
  }

  const content = message.content ?? '';
  const natural: MessagePresentation =
    content.length > DOCUMENT_LENGTH_THRESHOLD ||
    hasCodeBlock(content) ||
    hasMarkdownTable(content) ||
    countListItems(content) >= LONG_LIST_ITEM_THRESHOLD
      ? 'document'
      : 'bubble';

  if (options.streaming && options.previous === 'document') {
    return 'document';
  }

  return natural;
}
