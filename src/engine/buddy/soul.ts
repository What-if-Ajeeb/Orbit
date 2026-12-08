/**
 * Optional Buddy "soul" copy.
 *
 * The default is always the local template quirk from deterministic bones. An
 * AI soul happens only after an explicit user action, uses the narrow Buddy
 * completion route once, and is kept in memory. It is never stored, never
 * written to chat, and never grants the Buddy agent powers.
 */

import { requestBuddyCompletion } from '@/engine/ai/buddy-chat';
import { getBuddyBones, getBuddyQuirkLine } from '@/engine/buddy/bones';
import { getForm } from '@/engine/buddy/species';
import type { UserBuddy } from '@/engine/buddy/types';

export const BUDDY_SOUL_MAX_LENGTH = 80;

const SOUL_PROMPT =
  'Write one tiny, specific, wholesome quirk for this buddy. One short sentence, no quotes, no labels, max 80 characters.';

export type BuddySoulSource = 'ai' | 'local';

export interface BuddySoul {
  text: string;
  source: BuddySoulSource;
  offline: boolean;
}

/** Collapses provider output to one safe, bounded line. */
export function normalizeBuddySoulText(raw: string): string {
  const clean = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '');
  if (!clean) return '';

  const characters = Array.from(clean);
  if (characters.length <= BUDDY_SOUL_MAX_LENGTH) return clean;
  return `${characters.slice(0, BUDDY_SOUL_MAX_LENGTH - 1).join('')}…`;
}

/** Local template quirk, used by default and whenever AI is unavailable. */
export function localBuddySoul(buddy: UserBuddy): BuddySoul {
  const rarity = getForm(buddy.currentFormId)?.rarity ?? 'common';
  const text = normalizeBuddySoulText(
    getBuddyQuirkLine(getBuddyBones(buddy.id, buddy.speciesId, rarity))
  );
  return { text, source: 'local', offline: true };
}

/**
 * One explicit AI request. Chat context is disabled and tools are never
 * exposed; every provider failure falls back to the local template quirk.
 */
export async function requestBuddySoul(buddy: UserBuddy): Promise<BuddySoul> {
  const local = localBuddySoul(buddy);

  try {
    const result = await requestBuddyCompletion({
      buddy,
      message: SOUL_PROMPT,
      contextEvents: [],
      lastAssistantReply: null,
      includeChatContext: false,
    });

    if (result.source !== 'ai') return local;
    const text = normalizeBuddySoulText(result.text);
    return text ? { text, source: 'ai', offline: false } : local;
  } catch {
    return local;
  }
}
