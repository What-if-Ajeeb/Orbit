import * as Speech from 'expo-speech';

export type VoiceTtsSettings = {
  voiceId?: string | null;
  speed?: number;
  language?: string | null;
};

export type VoiceTtsEvents = {
  onSentenceStart?: (sentence: string) => void;
  onSentenceDone?: (sentence: string) => void;
  onQueueEmpty?: () => void;
  onError?: (error: Error) => void;
};

const MIN_DONE_TIMEOUT_MS = 3_000;
const MS_PER_CHAR = 90;
const MAX_DONE_TIMEOUT_MS = 60_000;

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
    settings: VoiceTtsSettings = {}
  ) {
    this.settings = settings;
  }

  setSettings(settings: VoiceTtsSettings): void {
    this.settings = { ...this.settings, ...settings };
  }

  pending(): number {
    return this.queue.length + (this.current ? 1 : 0);
  }

  isSpeaking(): boolean {
    return this.current !== null;
  }

  enqueue(sentence: string): void {
    const text = sentence.trim();

    if (!text) {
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

    void Speech.stop();
  }

  async pause(): Promise<boolean> {
    try {
      await Speech.pause();
      return true;
    } catch {
      return false;
    }
  }

  async resume(): Promise<boolean> {
    try {
      await Speech.resume();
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

    Speech.speak(sample, {
      voice: voiceId,
      language: this.settings.language ?? undefined,
      rate: this.settings.speed,
      onDone: () => this.finish(generation),
      onStopped: () => this.finish(generation),
      onError: (error) => this.fail(generation, error),
    });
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
    this.events.onSentenceStart?.(sentence);
    this.timeout = setTimeout(() => this.finish(generation), doneTimeoutFor(sentence));

    Speech.speak(sentence, {
      voice: this.settings.voiceId ?? undefined,
      language: this.settings.language ?? undefined,
      rate: this.settings.speed,
      onDone: () => this.finish(generation),
      onStopped: () => this.finish(generation),
      onError: (error) => this.fail(generation, error),
    });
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

    this.events.onError?.(error);
    this.events.onQueueEmpty?.();
  }
}
