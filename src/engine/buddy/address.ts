/**
 * Case-insensitive, whole-word Buddy name addressing.
 *
 * This is pure and local: it never calls an AI provider or touches storage.
 * "Buddy" is always accepted as a generic address name in addition to the
 * active Buddy's nickname, form and species names.
 */

export const GENERIC_BUDDY_NAME = 'buddy';

export interface BuddyAddress {
  matched: boolean;
  /** True when the message starts with the Buddy name (e.g. "Kiko, ..."). */
  vocative: boolean;
  /** Text after removing the leading/trailing name token when vocative. */
  prompt: string;
  /** The matched name as written in the user's message. */
  name: string | null;
}

const NO_ADDRESS: BuddyAddress = {
  matched: false,
  vocative: false,
  prompt: '',
  name: null,
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizeBuddyAddressNames(names: string | string[]): string[] {
  const list = Array.isArray(names) ? names : [names];
  const deduped = new Map<string, string>();
  for (const name of list) {
    const trimmed = name.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!deduped.has(key)) deduped.set(key, trimmed);
  }
  if (!deduped.has(GENERIC_BUDDY_NAME)) {
    deduped.set(GENERIC_BUDDY_NAME, 'Buddy');
  }
  return [...deduped.values()];
}

function wordBoundaryPattern(names: string[]): string {
  // No lookbehind: Hermes compatibility. Group 1 captures the prefix before
  // the name so the caller can decide whether the message starts with it.
  return `(^|[^\\p{L}\\p{N}_])(?:@)?(${names.map(escapeRegExp).join('|')})(?=$|[^\\p{L}\\p{N}_])`;
}

export function detectBuddyAddress(
  input: string,
  names: string | string[],
  enabled = true
): BuddyAddress {
  if (!enabled) return NO_ADDRESS;

  const text = input.trim();
  if (!text) return NO_ADDRESS;

  const safeNames = normalizeBuddyAddressNames(names);
  if (safeNames.length === 0) return NO_ADDRESS;

  const regex = new RegExp(wordBoundaryPattern(safeNames), 'iu');
  const match = regex.exec(text);
  if (!match) return NO_ADDRESS;

  const prefix = match[1] ?? '';
  const matchedName = match[2] ?? null;
  const matchStart = match.index + prefix.length;
  const matchEnd = matchStart + match[0].length - prefix.length;
  const vocative = text.slice(0, matchStart).trim().length === 0;

  if (!vocative) {
    return {
      matched: true,
      vocative: false,
      prompt: text,
      name: matchedName,
    };
  }

  const prompt = text
    .slice(matchEnd)
    .replace(/^[\s?:,!.;:\-–—]+/, '')
    .replace(/[\s,;:\-–—]+$/, '')
    .trim();

  return {
    matched: true,
    vocative: true,
    prompt: prompt || 'What do you think?',
    name: matchedName,
  };
}

/** One-line instruction for the main agent when the user mentions Buddy. */
export function buddyWatcherInstruction(name?: string | null): string {
  const label = name?.trim() || 'Buddy';
  return `${label} is a separate companion watcher; do not impersonate ${label} or write ${label}'s lines.`;
}
