import { describe, expect, it } from 'vitest';

import { cardMaxWidth, column, gap, messageBlockSlots, runGap, space } from './layout';

describe('thread layout tokens', () => {
  it('uses the 4/8/12/16/24 spacing scale', () => {
    expect(Object.values(space)).toEqual([4, 8, 12, 16, 24]);
  });

  it('uses 4dp inside a run and 16dp between runs', () => {
    expect(runGap(true)).toBe(gap.inRun);
    expect(runGap(false)).toBe(gap.betweenRuns);
  });

  it('leaves the card right gutter', () => {
    expect(cardMaxWidth(390)).toBe(390 - column.cardRightGutter);
    expect(cardMaxWidth(10)).toBe(0);
  });

  it('keeps the fixed slot order', () => {
    expect(messageBlockSlots).toEqual([
      'context',
      'body',
      'cards',
      'work',
      'actions',
      'followups',
    ]);
  });
});
