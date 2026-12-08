import { describe, expect, it } from 'vitest';

import { prepareIteration } from '@/engine/hybrid-agent/turn-iteration-prep';

describe('turn iteration preparation', () => {
  it('marks the final round without aborting', () => {
    expect(prepareIteration({ round: 0, maxRounds: 3 })).toMatchObject({
      round: 0,
      maxRounds: 3,
      isLastRound: false,
      abortReason: null,
    });

    expect(prepareIteration({ round: 2, maxRounds: 3 }).isLastRound).toBe(true);
  });

  it('returns an abort reason when the signal is already aborted', () => {
    const controller = new AbortController();
    controller.abort();

    expect(prepareIteration({ round: 0, signal: controller.signal })).toMatchObject({
      abortReason: 'AI request cancelled.',
    });
  });

  it('rejects invalid rounds and empty budgets', () => {
    expect(() => prepareIteration({ round: -1 })).toThrow();
    expect(() => prepareIteration({ round: 1.5 })).toThrow();
    expect(() => prepareIteration({ round: 0, maxRounds: 0 })).toThrow();
  });
});
