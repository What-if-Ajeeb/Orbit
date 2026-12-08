import { describe, expect, it } from 'vitest';

import { compactContext, estimateTokensRough, withinTokenBudget } from '@/engine/hybrid-agent/context-engine';

describe('context engine', () => {
  it('estimates tokens roughly', () => {
    expect(estimateTokensRough('abcd')).toBe(1);
    expect(withinTokenBudget('abcd', 1)).toBe(true);
  });

  it('compacts using existing compactHistory', () => {
    const result = compactContext(
      [
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'world' },
      ],
      { maxChars: 1000 }
    );
    expect(result).toBeTruthy();
  });
});
