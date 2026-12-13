import { describe, expect, it } from 'vitest';

import {
  COMPOSER_BOTTOM_GAP,
  composerBottomPadding,
  shouldShowFollowUps,
} from './composerSpacing';

describe('composerBottomPadding', () => {
  it('uses the small gap while the keyboard is visible', () => {
    expect(composerBottomPadding(true, 0)).toBe(COMPOSER_BOTTOM_GAP);
    expect(composerBottomPadding(true, 34)).toBe(COMPOSER_BOTTOM_GAP);
  });

  it('uses the safe area when the keyboard is hidden', () => {
    expect(composerBottomPadding(false, 34)).toBe(34);
    expect(composerBottomPadding(false, 12)).toBe(12);
  });

  it('never goes below the minimum gap', () => {
    expect(composerBottomPadding(false, 0)).toBe(COMPOSER_BOTTOM_GAP);
    expect(composerBottomPadding(false, 4)).toBe(COMPOSER_BOTTOM_GAP);
    expect(composerBottomPadding(false, Number.NaN)).toBe(COMPOSER_BOTTOM_GAP);
  });
});

describe('shouldShowFollowUps', () => {
  it('hides while the keyboard is open', () => {
    expect(shouldShowFollowUps(true, '')).toBe(false);
  });

  it('hides while the user types', () => {
    expect(shouldShowFollowUps(false, 'hello')).toBe(false);
  });

  it('shows only on an empty draft with the keyboard closed', () => {
    expect(shouldShowFollowUps(false, '')).toBe(true);
    expect(shouldShowFollowUps(false, '   ')).toBe(true);
  });
});
