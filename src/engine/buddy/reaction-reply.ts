/**
 * Stock Buddy bubble copy and the narrow addressed-by-name reply pipeline.
 *
 * The stock line is deterministic and comes from species/personality. A model
 * reply is optional, bounded to 140 characters, and always receives only a
 * redacted excerpt when chat context is on — otherwise event summaries only.
 */

import type { BuddyChatInput, BuddyChatResult } from '@/engine/ai/buddy-chat';
import { scanSensitiveContent } from '@/engine/ai/sensitive-scan';
import { getPersonality } from '@/engine/buddy/personality';
import { getForm, getSpecies } from '@/engine/buddy/species';
import type { BuddyAgentEvent } from '@/engine/buddy/events';
import type { UserBuddy } from '@/engine/buddy/types';
import { redactSecrets } from '@/engine/permissions/redact';

export const BUDDY_BUBBLE_MAX_CHARS = 140;
export const BUDDY_EXCERPT_MAX_CHARS = 240;

export function clampBuddyBubble(raw: string, maxLength = BUDDY_BUBBLE_MAX_CHARS): string {
  const clean = raw
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`]+|["'`]+$/g, '');
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

/** Deterministic stock line from personality/species for name addressing. */
export function stockBuddyReply(buddy: UserBuddy): string {
  const personality = getPersonality(buddy.speciesId);
  const form = getForm(buddy.currentFormId);
  const species = getSpecies(buddy.speciesId);
  const base = personality.greeting || `Hi, ${buddy.nickname || form?.name || species?.name || 'Buddy'} here.`;
  return clampBuddyBubble(base);
}

/**
 * Redacts sensitive content using the same detector as `sensitive_check`
 * (secrets, payment details, personal data) plus the generic secret redactor,
 * then bounds the excerpt.
 */
export function redactBuddyChatExcerpt(raw: string, maxLength = BUDDY_EXCERPT_MAX_CHARS): string {
  let text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return '';

  const findings = scanSensitiveContent(text, 50);
  for (let index = findings.length - 1; index >= 0; index -= 1) {
    const finding = findings[index]!;
    text = `${text.slice(0, finding.start)}[redacted]${text.slice(finding.end)}`;
  }
  text = redactSecrets(text).replace(/\s+/g, ' ').trim();

  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function buildAddressedBuddyInput(input: {
  buddy: UserBuddy;
  message: string;
  includeChatContext: boolean;
  contextEvents?: readonly BuddyAgentEvent[];
  lastAssistantReply?: string | null;
}): BuddyChatInput {
  const message = input.includeChatContext
    ? `The user is talking to you. Redacted excerpt: ${redactBuddyChatExcerpt(input.message)}`
    : 'The user just addressed you by name. Reply with one short, warm, in-character reaction.';

  return {
    buddy: input.buddy,
    message,
    contextEvents: input.contextEvents ?? [],
    lastAssistantReply: input.includeChatContext ? input.lastAssistantReply ?? null : null,
    includeChatContext: input.includeChatContext,
  };
}

export async function requestBuddyBubbleReply(input: {
  buddy: UserBuddy;
  message: string;
  includeChatContext: boolean;
  contextEvents?: readonly BuddyAgentEvent[];
  lastAssistantReply?: string | null;
  timeoutMs?: number;
}): Promise<BuddyChatResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? 6_000);
  try {
    const { requestBuddyCompletion } = await import('@/engine/ai/buddy-chat');
    const result = await requestBuddyCompletion({
      ...buildAddressedBuddyInput(input),
      signal: controller.signal,
    });
    return result;
  } catch {
    return {
      text: '',
      source: 'local',
      offline: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function buddyStockSourceLabel(buddy: UserBuddy): string {
  return getForm(buddy.currentFormId)?.name || getSpecies(buddy.speciesId)?.name || buddy.nickname || 'Buddy';
}
