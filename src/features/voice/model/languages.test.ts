import { describe, expect, it } from 'vitest';

import {
  DEFAULT_VOICE_LANGUAGE,
  VOICE_LANGUAGES,
  isVoiceLanguage,
  voiceLanguageLabel,
  voiceLanguageShort,
} from './languages';

describe('voice languages', () => {
  it('offers English, Hindi and Bengali', () => {
    expect(VOICE_LANGUAGES.map((language) => language.id)).toEqual([
      'en-US',
      'hi-IN',
      'bn-IN',
    ]);
    expect(DEFAULT_VOICE_LANGUAGE).toBe('en-US');
  });

  it('validates and labels', () => {
    expect(isVoiceLanguage('hi-IN')).toBe(true);
    expect(isVoiceLanguage('fr-FR')).toBe(false);
    expect(voiceLanguageLabel('bn-IN')).toBe('Bengali');
    expect(voiceLanguageShort('bn-IN')).toBe('বাং');
  });
});
