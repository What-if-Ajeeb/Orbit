export type VoiceTtsSettings = {
  voiceId?: string | null;
  speed?: number;
  language?: string | null;
};

export type VoiceTtsHandlers = {
  onDone: () => void;
  onError: (error: Error) => void;
};

/**
 * One sentence of speech. The current implementation is the system TTS; an
 * on-device Kokoro engine can implement this port later without touching the
 * queue or the voice screen.
 */
export type VoiceTtsProvider = {
  id: string;
  prepare(settings: VoiceTtsSettings): Promise<VoiceTtsSettings>;
  speak(text: string, handlers: VoiceTtsHandlers, settings: VoiceTtsSettings): void;
  stop(): void;
  pause?(): Promise<void>;
  resume?(): Promise<void>;
};
