/**
 * Hermes-style silent completion marker.
 *
 * A scheduled run that has nothing to tell the user replies with this exact
 * marker. The run still persists its task and verification; only the delivery
 * notification is suppressed. The marker is never stripped from the stored
 * reply, so the user can audit what the agent said.
 */
export const SILENT_REPLY_MARKER = '[SILENT]';

export function isSilentReply(reply: string): boolean {
  return reply.trimStart().startsWith(SILENT_REPLY_MARKER);
}
