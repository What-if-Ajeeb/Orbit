/**
 * Hidden, in-memory Buddy decision diagnostics.
 *
 * Only reason codes and sanitized event kinds are kept — never message bodies,
 * prompts, tool arguments or other transcripts. The ring buffer is bounded to
 * the last 20 decisions and intentionally does not persist across restarts.
 */

export type BuddyDecisionReason =
  | 'fired'
  | 'muted'
  | 'off'
  | 'cooldown'
  | 'typing'
  | 'no-trigger'
  | 'provider-unavailable'
  | 'name-detected'
  | 'stock-only';

export interface BuddyDiagnosticEntry {
  at: number;
  reason: BuddyDecisionReason;
  eventType?: string;
  mode?: string;
}

export const MAX_BUDDY_DIAGNOSTICS = 20;

let entries: BuddyDiagnosticEntry[] = [];
const listeners = new Set<(entries: readonly BuddyDiagnosticEntry[]) => void>();

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener(entries);
    } catch {
      // Diagnostics are best-effort and can never affect execution.
    }
  }
}

export function recordBuddyDecision(input: {
  reason: BuddyDecisionReason;
  eventType?: string;
  mode?: string;
  at?: number;
}): BuddyDiagnosticEntry {
  const entry: BuddyDiagnosticEntry = {
    at: input.at ?? Date.now(),
    reason: input.reason,
    ...(input.eventType ? { eventType: input.eventType } : {}),
    ...(input.mode ? { mode: input.mode } : {}),
  };
  entries = [...entries, entry].slice(-MAX_BUDDY_DIAGNOSTICS);
  notify();
  return entry;
}

export function getBuddyDiagnostics(): readonly BuddyDecisionEntry[] {
  return entries;
}

export type BuddyDecisionEntry = BuddyDiagnosticEntry;

export function subscribeBuddyDiagnostics(
  listener: (entries: readonly BuddyDiagnosticEntry[]) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetBuddyDiagnostics(): void {
  entries = [];
  notify();
}
