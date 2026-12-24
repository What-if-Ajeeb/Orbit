import { describe, expect, it } from 'vitest';

import {
  COMPOSER_BOTTOM_GAP,
  capComposerInputHeight,
  composerBottomPadding,
  composerInputHeight,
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

describe('capComposerInputHeight', () => {
  const base = {
    baseMax: 134,
    minHeight: 48,
    reservedChrome: 12,
  };

  it('leaves the normal cap alone when the keyboard is closed', () => {
    expect(capComposerInputHeight({ ...base, windowHeight: 300, keyboardVisible: false })).toBe(
      134
    );
  });

  it('caps to about 40% of a small window while the keyboard is open', () => {
    // 300 * 0.4 = 120, minus 12dp of container chrome = 108.
    expect(capComposerInputHeight({ ...base, windowHeight: 300, keyboardVisible: true })).toBe(
      108
    );
    // 200 * 0.4 = 80, minus 12 = 68.
    expect(capComposerInputHeight({ ...base, windowHeight: 200, keyboardVisible: true })).toBe(
      68
    );
  });

  it('never goes below the one-line minimum', () => {
    expect(capComposerInputHeight({ ...base, windowHeight: 100, keyboardVisible: true })).toBe(48);
  });
});

describe('composerInputHeight', () => {
  const base = {
    verticalPadding: 12,
    minHeight: 46,
    maxHeight: 134,
  };

  it('does not double-count Android input padding', () => {
    // Android contentSize already includes the 12dp top and bottom padding.
    expect(composerInputHeight({ ...base, platform: 'android', contentHeight: 47 })).toBe(47);
  });

  it('adds input padding on iOS where contentSize is text-only', () => {
    expect(composerInputHeight({ ...base, platform: 'ios', contentHeight: 22 })).toBe(46);
  });

  it('clamps to the single-line minimum and the scroll cap', () => {
    expect(composerInputHeight({ ...base, platform: 'android', contentHeight: 18 })).toBe(46);
    expect(composerInputHeight({ ...base, platform: 'android', contentHeight: 240 })).toBe(134);
    expect(composerInputHeight({ ...base, platform: 'ios', contentHeight: 240 })).toBe(134);
    expect(composerInputHeight({ ...base, platform: 'ios', contentHeight: Number.NaN })).toBe(46);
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
