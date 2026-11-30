/**
 * Pure, local detector for asking the active Buddy by name.
 *
 * This is only a matcher: it never calls the agent, an AI provider, a tool, or
 * storage. The caller decides whether a Buddy is active and what to do with the
 * extracted prompt.
 */

export type BuddyAskPattern = 'direct' | 'greeting' | 'mention' | 'opinion' | 'request' | 'solo';

export interface BuddyAsk {
  matched: boolean;
  pattern: BuddyAskPattern | null;
  prompt: string;
}

const NO_MATCH: BuddyAsk = { matched: false, pattern: null, prompt: '' };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeNames(names: string | string[]): string[] {
  const list = Array.isArray(names) ? names : [names];
  return [...new Set(list.map((name) => name.trim()).filter(Boolean))];
}

/**
 * Case-insensitive, nickname-aware name addressing. Names must be whole words,
 * so "akiko" or "mikiko" never trigger a reply meant for "Kiko".
 */
export function detectBuddyAsk(
  input: string,
  names: string | string[],
  enabled = true
): BuddyAsk {
  if (!enabled) return NO_MATCH;

  const text = input.trim();
  const safeNames = normalizeNames(names).map(escapeRegExp);
  if (!text || safeNames.length === 0) return NO_MATCH;

  const name = `(?:${safeNames.join('|')})`;
  const patterns: { pattern: BuddyAskPattern; regex: RegExp }[] = [
    {
      pattern: 'direct',
      regex: new RegExp(`^\\s*(?:@)?${name}\\b\\s*[,:!\\-–—]?\\s*`, 'i'),
    },
    {
      pattern: 'greeting',
      regex: new RegExp(
        `(^|\\s)(?:hey|hi|yo|ok|okay|listen)\\s+${name}\\b\\s*[,:!?\\-–—]?\\s*`,
        'i'
      ),
    },
    {
      pattern: 'mention',
      regex: new RegExp(`(^|\\s)@${name}\\b\\s*[,:!?\\-–—]?\\s*`, 'i'),
    },
    {
      pattern: 'opinion',
      regex: new RegExp(
        `\\b(?:what\\s+does|what\\s+would|what(?:'s|\\s+is)|how\\s+would)\\s+${name}\\b` +
          `(?:\\s+(?:think|see|feel|say|read|handle))?\\s*(?:about|on|of)?\\s*`,
        'i'
      ),
    },
    {
      pattern: 'request',
      regex: new RegExp(`\\b(?:ask|ask\\s+for|get)\\s+${name}\\b\\s*(?:about|on|re)?\\s*`, 'i'),
    },
    {
      pattern: 'solo',
      regex: new RegExp(`^\\s*${name}\\b\\s*[?]?\\s*$`, 'i'),
    },
  ];

  for (const candidate of patterns) {
    if (!candidate.regex.test(text)) continue;
    const prompt = text
      .replace(candidate.regex, '')
      .replace(/^[\s?:,!\-–—]+/, '')
      .replace(/[\s,;:\-–—]+$/, '')
      .trim();
    return {
      matched: true,
      pattern: candidate.pattern,
      prompt: prompt || 'What do you think?',
    };
  }

  return NO_MATCH;
}
