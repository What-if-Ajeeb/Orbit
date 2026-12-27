/**
 * Opt-in, bounded context for ask-by-name Buddy replies.
 *
 * The agent's tools, memory, files, approvals, and task records are never
 * included. Only a small window of already-sanitized Buddy observations and an
 * optional redacted preview of the assistant's last reply are rendered here.
 */

import { reactionToolCategory } from '@/engine/buddy/engine/reaction-text';
import type { BuddyAgentEvent } from '@/engine/buddy/events';
import { redactSecrets } from '@/engine/permissions/redact';

export const MAX_BUDDY_CONTEXT_EVENTS = 10;
export const MAX_BUDDY_CONTEXT_CHARS = 1_200;
export const MAX_LAST_REPLY_CHARS = 800;

function eventLine(event: BuddyAgentEvent): string | null {
  switch (event.type) {
    case 'task_created':
      return `Task created at ${event.priorityBucket} priority.`;
    case 'task_started':
      return `Work started in ${event.phase} phase.`;
    case 'task_progress':
      return `Progress: ${event.progressKind}.`;
    case 'tool_started':
      return `${reactionToolCategory(event.toolName)} check started.`;
    case 'tool_completed':
      return `${reactionToolCategory(event.toolName)} check ${event.outcome} (${event.durationBucket}).`;
    case 'approval_required':
      return `Approval needed for a ${event.reasonCode} reason.`;
    case 'task_waiting':
      return `Waiting on ${event.waitReason}.`;
    case 'task_completed':
      return `Task ${event.verified ? 'verified' : 'unverified'} at ${event.priorityBucket} priority.`;
    case 'task_failed':
      return `Task stopped: ${event.failureKind}.`;
    case 'agent_idle':
      return `Agent idle after ${event.idleReason}.`;
    case 'user_interaction':
      return `Interaction: ${event.interaction}.`;
    case 'assistant_finished':
      return `Assistant turn finished (${event.outcome}${event.hadTools ? ', tools used' : ''}).`;
    case 'approval_granted':
      return `Approval granted for a ${reactionToolCategory(event.toolName)} step.`;
    case 'approval_denied':
      return `Approval denied for a ${reactionToolCategory(event.toolName)} step.`;
    case 'error':
      return `An ${event.errorKind} error was recorded.`;
    case 'addressed_by_name':
      return 'The user addressed Buddy by name.';
  }
}

function clamp(value: string, maxLength: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Builds a read-only context block. Returning an empty string when there is
 * nothing safe to share is intentional: no placeholder prose is invented.
 */
export function buildBuddyChatContext(
  events: readonly BuddyAgentEvent[],
  lastAssistantReply?: string | null,
  options: { includeChat?: boolean } = {}
): string {
  const lines: string[] = [];
  const recent = events.slice(-MAX_BUDDY_CONTEXT_EVENTS);

  for (const event of recent) {
    const line = eventLine(event);
    if (line) lines.push(`- ${line}`);
  }

  if (options.includeChat && typeof lastAssistantReply === 'string' && lastAssistantReply.trim()) {
    const reply = clamp(redactSecrets(lastAssistantReply), MAX_LAST_REPLY_CHARS);
    if (reply) lines.push(`- Last agent reply (excerpt): ${reply}`);
  }

  return clamp(lines.join('\n'), MAX_BUDDY_CONTEXT_CHARS);
}
