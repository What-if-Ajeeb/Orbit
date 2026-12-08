import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '@/engine/chat/chat';
import { suggestFollowUps } from '@/engine/chat/chat-followups';

function reply(content: string, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 1,
    role: 'assistant',
    content,
    traces: [],
    artifacts: [],
    createdAt: 1,
    ...overrides,
  };
}

describe('suggestFollowUps', () => {
  it('offers code-specific prompts under a reply with a code block', () => {
    expect(suggestFollowUps(reply('Here is the fix:\n```ts\nconst x = 1;\n```'))).toEqual([
      'Explain this code line by line',
      'Show a simpler version',
    ]);
  });

  it('offers list-specific prompts under a structured reply', () => {
    expect(suggestFollowUps(reply('Plan:\n1. Draft\n2. Review'))).toEqual([
      'Expand on the first point',
      'Turn this into a checklist',
    ]);
  });

  it('offers a continuation for a stopped reply', () => {
    expect(suggestFollowUps(reply('Partial answer', { interrupted: true }))).toEqual([
      'Continue where you left off',
      'Summarize what you have so far',
    ]);
  });

  it('keeps short answers short on suggestions', () => {
    expect(suggestFollowUps(reply('Yes, that works.'))).toEqual(['Tell me more about that']);
  });

  it('offers summary and next-step prompts for a long answer', () => {
    expect(suggestFollowUps(reply('A detailed answer. '.repeat(20)))).toEqual([
      'Give me a shorter summary',
      'What should I do next?',
    ]);
  });

  it('drops prompts the user already asked', () => {
    expect(
      suggestFollowUps(reply('A detailed answer. '.repeat(20)), ['Give me a shorter summary'])
    ).toEqual(['What should I do next?']);
  });

  it('returns nothing when every prompt would repeat the conversation', () => {
    expect(
      suggestFollowUps(reply('A detailed answer. '.repeat(20)), [
        'give me a shorter summary',
        'what should I do next?',
      ])
    ).toEqual([]);
  });

  it('never suggests under user, Buddy or empty messages', () => {
    expect(suggestFollowUps(reply('Hello', { role: 'user' }))).toEqual([]);
    expect(
      suggestFollowUps(
        reply('Hello', { buddy: { source: 'ai', formId: 'fox_base', speciesId: 'fox' } })
      )
    ).toEqual([]);
    expect(suggestFollowUps(reply('   '))).toEqual([]);
  });
});
