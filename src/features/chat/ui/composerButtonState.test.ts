import { describe, expect, it } from 'vitest';

import { composerButtonState, type ComposerButtonState } from './composerButtonState';

type Case = [boolean, boolean, boolean, boolean, ComposerButtonState];

// hasText, listening, responding, voiceAvailable -> expected state
const CASES: Case[] = [
  [false, false, false, true, { primary: 'voice', showMic: true }],
  [true, false, false, true, { primary: 'send', showMic: false }],
  [false, true, false, true, { primary: 'voice', showMic: true }],
  [false, false, true, true, { primary: 'stop', showMic: false }],
  [true, true, false, true, { primary: 'voice', showMic: true }],
  [true, false, true, true, { primary: 'stop', showMic: false }],
  [false, true, true, true, { primary: 'stop', showMic: false }],
  [true, true, true, true, { primary: 'stop', showMic: false }],
  [false, false, false, false, { primary: 'hidden', showMic: false }],
  [true, false, false, false, { primary: 'send', showMic: false }],
];

describe('composerButtonState', () => {
  it.each(CASES)(
    'hasText=%s listening=%s responding=%s voiceAvailable=%s',
    (hasText, listening, responding, voiceAvailable, expected) => {
      expect(
        composerButtonState({ hasText, listening, responding, voiceAvailable })
      ).toEqual(expected);
    }
  );

  it('lets responding win over every other state', () => {
    expect(
      composerButtonState({
        hasText: true,
        listening: true,
        responding: true,
        voiceAvailable: false,
      })
    ).toEqual({ primary: 'stop', showMic: false });
  });
});
