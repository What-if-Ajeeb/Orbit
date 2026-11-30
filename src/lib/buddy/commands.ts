/**
 * Local-only Buddy composer commands.
 *
 * Parsing is pure: the caller owns storage, announcements and UI. A matched
 * command is never sent to the agent or written to chat.
 */

export type BuddyCommandKind = 'open' | 'off' | 'on' | 'unsupported';

export interface BuddyCommand {
  kind: BuddyCommandKind;
  raw: string;
}

export const BUDDY_COMMAND_HINTS = [
  { command: '/buddy', description: 'Open Buddy card' },
  { command: '/buddy off', description: 'Hide reactions' },
  { command: '/buddy on', description: 'Show reactions' },
] as const;

/** Returns null for ordinary text and unrelated slash commands. */
export function parseBuddyCommand(input: string): BuddyCommand | null {
  const raw = input.trim();
  if (!raw.startsWith('/')) return null;

  const [head, ...tail] = raw.split(/\s+/);
  if (head?.toLowerCase() !== '/buddy') return null;

  const argument = tail.join(' ').trim().toLowerCase();
  if (!argument) return { kind: 'open', raw };
  if (argument === 'off') return { kind: 'off', raw };
  if (argument === 'on') return { kind: 'on', raw };
  return { kind: 'unsupported', raw };
}
