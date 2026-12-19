import * as Speech from 'expo-speech';

import type {
  VoiceTtsHandlers,
  VoiceTtsProvider,
  VoiceTtsSettings,
} from './voice-tts-provider';
import { voiceError, voiceLog } from './voice-log';

export type { VoiceTtsSettings } from './voice-tts-provider';

export type VoiceTtsEvents = {
  onSentenceStart?: (sentence: string) => void;
  onSentenceDone?: (sentence: string) => void;
  onQueueEmpty?: () => void;
  onError?: (error: Error) => void;
};

const MIN_DONE_TIMEOUT_MS = 3_000;
const MS_PER_CHAR = 90;
const MAX_DONE_TIMEOUT_MS = 60_000;

/** Device locale, with a safe English fallback. */
export function defaultSpeechLanguage(): string {
  return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US';
}

/** Prefer an installed voice for the requested language, else en-US. */
export function pickSpeechLanguage(
  preferred: string | null | undefined,
  voices: readonly { language: string }[]
): string {
  const wanted = (preferred || defaultSpeechLanguage()).toLowerCase();
  const exact = voices.find((voice) => voice.language.toLowerCase() === wanted);

  if (exact) return exact.language;

  const base = wanted.split('-')[0];
  const sameLanguage = voices.find((voice) => voice.language.toLowerCase().startsWith(base));

  return sameLanguage?.language ?? 'en-US';
}

/** System TTS today; a Kokoro engine can implement the same port later. */
export const expoSpeechTtsProvider: VoiceTtsProvider = {
  id: 'expo-speech',
  async prepare(settings) {
    const voices = await Speech.getAvailableVoicesAsync();

    if (voices.length === 0) {
      throw new Error('No speech voice is installed on this device.');
    }

    return {
      ...settings,
      language: pickSpeechLanguage(settings.language, voices),
    };
  },
  speak(text, handlers: VoiceTtsHandlers, settings) {
    Speech.speak(text, {
      voice: settings.voiceId ?? undefined,
      language: settings.language ?? defaultSpeechLanguage(),
      rate: settings.speed,
      onDone: handlers.onDone,
      onStopped: handlers.onDone,
      onError: handlers.onError,
    });
  },
  stop() {
    void Speech.stop();
  },
  async pause() {
    await Speech.pause();
  },
  async resume() {
    await Speech.resume();
  },
};

/** One short spoken check for diagnostics. */
export function speakTest(): void {
  Speech.speak('Orbit voice test.', { language: defaultSpeechLanguage() });
}

/** Fallback when a platform never calls onDone. */
export function doneTimeoutFor(sentence: string): number {
  return Math.min(
    MAX_DONE_TIMEOUT_MS,
    Math.max(MIN_DONE_TIMEOUT_MS, sentence.length * MS_PER_CHAR)
  );
}

/**
 * Speaks one sentence at a time. The queue never overlaps utterances and stops
 * immediately for barge-in. Pause/resume report whether the platform supports
 * them (Android does not).
 */
export class VoiceTtsQueue {
  private queue: string[] = [];
  private current: string | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private emptyNotified = false;
  private settings: VoiceTtsSettings;

  constructor(
    private readonly events: VoiceTtsEvents = {},
    settings: VoiceTtsSettings = {},
    private readonly provider: VoiceTtsProvider = expoSpeechTtsProvider
  ) {
    this.settings = settings;
  }

  setSettings(settings: VoiceTtsSettings): void {
    this.settings = { ...this.settings, ...settings };
  }

  /** Loads voice data and resolves a language that actually exists. */
  async prepare(): Promise<void> {
    this.settings = await this.provider.prepare(this.settings);
  }

  pending(): number {
    return this.queue.length + (this.current ? 1 : 0);
  }

  isSpeaking(): boolean {
    return this.current !== null;
  }

  enqueue(sentence: string): void {
    const text = sentence.trim();

    if (!text || text === this.current || text === this.queue[this.queue.length - 1]) {
      return;
    }

    this.queue.push(text);
    this.emptyNotified = false;
    this.next();
  }

  stop(): void {
    this.generation += 1;
    this.queue = [];
    this.current = null;

    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }

    this.provider.stop();
  }

  async pause(): Promise<boolean> {
    if (!this.provider.pause) return false;

    try {
      await this.provider.pause();
      return true;
    } catch {
      return false;
    }
  }

  async resume(): Promise<boolean> {
    if (!this.provider.resume) return false;

    try {
      await this.provider.resume();
      return true;
    } catch {
      return false;
    }
  }

  preview(voiceId: string): void {
    this.stop();
    const generation = this.generation;
    const sample = 'This is how I sound.';
    this.current = sample;
    this.events.onSentenceStart?.(sample);

    this.provider.speak(
      sample,
      {
        onDone: () => this.finish(generation),
        onError: (error) => this.fail(generation, error),
      },
      { ...this.settings, voiceId }
    );
  }

  private next(): void {
    if (this.current) {
      return;
    }

    const sentence = this.queue.shift();

    if (!sentence) {
      if (!this.emptyNotified) {
        this.emptyNotified = true;
        this.events.onQueueEmpty?.();
      }
      return;
    }

    const generation = this.generation;
    this.current = sentence;
    voiceLog('TTS started', { sentence, language: this.settings.language });
    this.events.onSentenceStart?.(sentence);
    this.timeout = setTimeout(() => this.finish(generation), doneTimeoutFor(sentence));

    this.provider.speak(sentence, {
      onDone: () => this.finish(generation),
      onError: (error) => this.fail(generation, error),
    }, this.settings);
  }

  private finish(generation: number): void {
    if (generation !== this.generation || !this.current) {
      return;
    }

    const sentence = this.current;
    this.current = null;

    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }

    voiceLog('TTS finished', { sentence });
    this.events.onSentenceDone?.(sentence);
    this.next();
  }

  private fail(generation: number, error: Error): void {
    if (generation !== this.generation) {
      return;
    }

    this.current = null;
    this.queue = [];

    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }

    voiceError('TTS error', error);
    this.events.onError?.(error);
    this.events.onQueueEmpty?.();
  }
}
