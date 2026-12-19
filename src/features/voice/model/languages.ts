export const VOICE_LANGUAGES = [
  { id: 'en-US', label: 'English', short: 'EN' },
  { id: 'hi-IN', label: 'Hindi', short: 'हिं' },
  { id: 'bn-IN', label: 'Bengali', short: 'বাং' },
] as const;

export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number]['id'];

export const DEFAULT_VOICE_LANGUAGE: VoiceLanguage = 'en-US';

export function isVoiceLanguage(value: unknown): value is VoiceLanguage {
  return VOICE_LANGUAGES.some((language) => language.id === value);
}

export function voiceLanguageLabel(value: VoiceLanguage): string {
  return VOICE_LANGUAGES.find((language) => language.id === value)?.label ?? 'English';
}

export function voiceLanguageShort(value: VoiceLanguage): string {
  return VOICE_LANGUAGES.find((language) => language.id === value)?.short ?? 'EN';
}
