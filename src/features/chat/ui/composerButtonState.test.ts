import { describe, expect, it } from 'vitest';

import { composerButtonState, type ComposerButtonState } from './composerButtonState';

type Case = [boolean, boolean, boolean, ComposerButtonState];

// hasText, listening, responding -> expected state
const CASES: Case[] = [
  [false, false, false, 'voice'],
  [true, false, false, 'send'],
  [false, true, false, 'listening'],
  [false, false, true, 'stop'],
  [true, true, false, 'listening'],
  [true, false, true, 'stop'],
  [false, true, true, 'stop'],
  [true, true, true, 'stop'],
];

describe('composerButtonState', () => {
  it.each(CASES)(
    'hasText=%s listening=%s responding=%s -> %s',
    (hasText, listening, responding, expected) => {
      expect(composerButtonState({ hasText, listening, responding })).toBe(expected);
    }
  );

  it('lets responding win over send', () => {
    expect(composerButtonState({ hasText: true, listening: false, responding: true })).toBe('stop');
  });

  it('shows stop-listening while listening', () => {
    expect(composerButtonState({ hasText: false, listening: true, responding: false })).toBe(
      'listening'
    );
  });
});
