import type { ChatMessage } from '@/engine/chat/chat';

/**
 * Small, deterministic follow-up prompts for a completed assistant reply.
 *
 * ORBIT never asks the model for extra "suggested" turns: prompts are derived
 * from the shape of the reply and filtered against what the user already
 * asked, so the row stays useful without repeating the conversation.
 */

const MAX_SUGGESTIONS = 2;

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function repeatsPrompt(candidate: string, prompts: string[]): boolean {
  const candidateKey = normalise(candidate);
  if (!candidateKey) return true;

  return prompts.some((prompt) => {
    const promptKey = normalise(prompt);
    if (!promptKey) return false;
    return promptKey === candidateKey || promptKey.includes(candidateKey) || candidateKey.includes(promptKey);
  });
}

/**
 * Returns up to two relevant prompts, or an empty list when nothing useful
 * remains. Callers hide the whole row for an empty result.
 */
export function suggestFollowUps(message: ChatMessage, recentUserPrompts: string[] = []): string[] {
  if (message.role !== 'assistant' || message.buddy || message.content.trim().length === 0) {
    return [];
  }

  const content = message.content;
  let candidates: string[];

  if (message.interrupted === true) {
    candidates = ['Continue where you left off', 'Summarize what you have so far'];
  } else if (/```/.test(content)) {
    candidates = ['Explain this code line by line', 'Show a simpler version'];
  } else if (/^\s*(?:[-*•]|\d+[.)])\s+/m.test(content)) {
    candidates = ['Expand on the first point', 'Turn this into a checklist'];
  } else if (content.length < 140) {
    candidates = ['Tell me more about that'];
  } else {
    candidates = ['Give me a shorter summary', 'What should I do next?'];
  }

  const selected: string[] = [];

  for (const candidate of candidates) {
    if (selected.some((item) => normalise(item) === normalise(candidate))) continue;
    if (repeatsPrompt(candidate, recentUserPrompts)) continue;
    selected.push(candidate);
    if (selected.length === MAX_SUGGESTIONS) break;
  }

  return selected;
}
