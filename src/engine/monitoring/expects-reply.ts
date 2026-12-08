/**
 * Deterministic, local heuristic for the chat follow-up signal. It stores only
 * a boolean in message meta; no message body is copied into monitoring data.
 */
export function expectsReplyFromReply(content: string): boolean {
  const text = content.trim();
  if (!text || text.length > 2_000) return false;

  // A polite follow-up question is the only case that opens a gone-quiet loop.
  return /\?\s*$/.test(text) || /\b(let me know|tell me|what do you think|shall I)\b/i.test(text);
}
