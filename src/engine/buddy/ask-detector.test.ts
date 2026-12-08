import { describe, expect, it } from 'vitest';

import { detectBuddyAsk } from '@/engine/buddy/ask-detector';

describe('detectBuddyAsk', () => {
  it('matches a name at the start of a message', () => {
    expect(detectBuddyAsk('Kiko, what do you think about this plan?', 'Kiko')).toMatchObject({
      matched: true,
      pattern: 'direct',
      prompt: 'what do you think about this plan?',
    });
  });

  it('matches an @mention anywhere in the message', () => {
    expect(detectBuddyAsk('Can you check this, @Kiko?', 'Kiko')).toMatchObject({
      matched: true,
      pattern: 'mention',
      prompt: 'Can you check this',
    });
  });

  it('matches opinion and request phrasings', () => {
    const opinion = detectBuddyAsk('What does Kiko think about the new flow?', 'Kiko');
    expect(opinion.matched).toBe(true);
    expect(opinion.prompt).toContain('new flow');
    expect(opinion.prompt).not.toContain('Kiko');

    const request = detectBuddyAsk('Ask Kiko about the new flow', 'Kiko');
    expect(request.matched).toBe(true);
    expect(request.prompt).toBe('the new flow');
  });

  it('handles a bare name with a default prompt', () => {
    expect(detectBuddyAsk('Kiko?', 'Kiko')).toMatchObject({
      matched: true,
      prompt: 'What do you think?',
    });
  });

  it('is case-insensitive and supports nicknames', () => {
    expect(detectBuddyAsk('kiko, hello', ['Fox', 'Kiko']).matched).toBe(true);
    expect(detectBuddyAsk('Hey Little Fox, thoughts?', ['Kiko', 'Little Fox']).matched).toBe(true);
  });

  it('never matches a name embedded inside another word', () => {
    expect(detectBuddyAsk('akiko said hello', 'Kiko').matched).toBe(false);
    expect(detectBuddyAsk('mikiko run', 'Kiko').matched).toBe(false);
  });

  it('ignores plain agent turns and disabled detection', () => {
    expect(detectBuddyAsk('Please refactor the chat hook', 'Kiko').matched).toBe(false);
    expect(detectBuddyAsk('Kiko, what do you think?', 'Kiko', false).matched).toBe(false);
  });

  it('ignores empty input and empty name lists', () => {
    expect(detectBuddyAsk('', 'Kiko').matched).toBe(false);
    expect(detectBuddyAsk('Kiko, hello', []).matched).toBe(false);
  });
});
