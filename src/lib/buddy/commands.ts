/**
 * Buddy composer commands (local unless the user asks for a Soul).
 *
 * Parsing is pure: the caller owns storage, announcements and UI. A matched
 * command is never sent to the agent or written to chat. Only the explicit
 * `soul` command may ask the narrow Buddy AI route for one short quirk.
 */

export type BuddyCommandKind =
  | 'open'
  | 'card'
  | 'off'
  | 'on'
  | 'mute'
  | 'unmute'
  | 'pet'
  | 'soul'
  | 'unsupported';

export interface BuddyCommand {
  kind: BuddyCommandKind;
  raw: string;
}

export const BUDDY_COMMAND_HINTS = [
  { command: '/buddy', description: 'Open Buddy card' },
  { command: '/buddy pet', description: 'Pet Buddy' },
  { command: '/buddy mute', description: 'Mute reactions' },
  { command: '/buddy unmute', description: 'Restore reactions' },
  { command: '/buddy soul', description: 'Ask AI for a Buddy soul' },
] as const;

/** All supported forms, used only for the local unsupported-command hint. */
export const BUDDY_COMMAND_LIST = [
  '/buddy',
  '/buddy off',
  '/buddy on',
  '/buddy mute',
  '/buddy unmute',
  '/buddy pet',
  '/buddy soul',
] as const;

/** Returns null for ordinary text and unrelated slash commands. */
export function parseBuddyCommand(input: string): BuddyCommand | null {
  const raw = input.trim();
  if (!raw.startsWith('/')) return null;

  const [head, ...tail] = raw.split(/\s+/);
  if (head?.toLowerCase() !== '/buddy') return null;

  const argument = tail.join(' ').trim().toLowerCase();
  if (!argument) return { kind: 'open', raw };
  if (argument === 'card') return { kind: 'card', raw };
  if (argument === 'off') return { kind: 'off', raw };
  if (argument === 'on') return { kind: 'on', raw };
  if (argument === 'mute') return { kind: 'mute', raw };
  if (argument === 'unmute') return { kind: 'unmute', raw };
  if (argument === 'pet') return { kind: 'pet', raw };
  if (argument === 'soul') return { kind: 'soul', raw };
  return { kind: 'unsupported', raw };
}
