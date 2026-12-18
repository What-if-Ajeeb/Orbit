import {
  ExpoSpeechRecognitionModule,
  type ExpoSpeechRecognitionErrorEvent,
  type ExpoSpeechRecognitionResultEvent,
} from 'expo-speech-recognition';

import { friendlyVoiceError } from './voice-errors';
import { voiceError, voiceLog } from './voice-log';
import { acquire, owns, release } from './speechOwner';

export type VoiceSttHandlers = {
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string, code?: string) => void;
  /** `unexpected` is true when the recognizer ended without a final result. */
  onEnd?: (unexpected: boolean) => void;
};

export type VoiceSttStartOptions = {
  language: string;
  preferOnDevice: boolean;
} & VoiceSttHandlers;

/** Volume events arrive faster than the UI needs; keep about 15 fps. */
export const LEVEL_INTERVAL_MS = 66;

type Subscription = { remove: () => void };

function transcriptOf(event: ExpoSpeechRecognitionResultEvent): string {
  return (event.results ?? [])
    .map((result) => result.transcript)
    .join(' ')
    .trim();
}

/**
 * Continuous voice-mode recognition. Dictation keeps using useVoiceInput; this
 * adapter is the loop that can be started and cancelled by the session driver.
 */
export class VoiceSttSession {
  private subscriptions: Subscription[] = [];
  private handlers: VoiceSttHandlers = {};
  private active = false;
  private finalized = false;
  private ownerToken: number | null = null;
  private lastLevelAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly now: () => number = Date.now) {}

  async start(options: VoiceSttStartOptions): Promise<boolean> {
    this.cancel();
    this.handlers = options;
    this.active = true;
    this.finalized = false;
    this.lastLevelAt = Number.NEGATIVE_INFINITY;

    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
      this.handlers.onError?.(
        'Speech recognition is not available. Install Speech Services by Google or enable another recognizer.',
        'service-not-allowed'
      );
      this.active = false;
      return false;
    }

    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();

      voiceLog('Permission status', {
        granted: permission.granted,
        canAskAgain: permission.canAskAgain,
      });

      if (!permission.granted) {
        const blocked = !permission.granted && permission.canAskAgain === false;
        this.handlers.onError?.(
          blocked
            ? 'Microphone permission is blocked. Open settings to allow it.'
            : 'Microphone permission is required. Allow it to use voice mode.',
          blocked ? 'permission-blocked' : 'not-allowed'
        );
        this.active = false;
        return false;
      }
    } catch {
      this.handlers.onError?.('Voice mode could not request the microphone.', 'not-allowed');
      this.active = false;
      return false;
    }

    let onDevice =
      options.preferOnDevice && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();

    if (onDevice) {
      try {
        const supported = await ExpoSpeechRecognitionModule.getSupportedLocales({});
        // An empty installed list means the pack is unknown, not installed.
        if (!supported.installedLocales.includes(options.language)) {
          onDevice = false;
        }
      } catch {
        // Older Android cannot answer; use the normal recognizer.
        onDevice = false;
      }
    }

    this.ownerToken = acquire('voice');
    voiceLog('STT initialization', {
      language: options.language,
      preferOnDevice: options.preferOnDevice,
    });

    try {
      if ((await ExpoSpeechRecognitionModule.getStateAsync()) !== 'inactive') {
        ExpoSpeechRecognitionModule.abort();
      }
    } catch {
      // A missing native state is not fatal; acquire already aborted an owner.
    }

    this.subscriptions = [
      ExpoSpeechRecognitionModule.addListener('result', this.onResult),
      ExpoSpeechRecognitionModule.addListener('error', this.onError),
      ExpoSpeechRecognitionModule.addListener('end', this.onEnd),
      ExpoSpeechRecognitionModule.addListener('speechend', this.onSpeechEnd),
      ExpoSpeechRecognitionModule.addListener('volumechange', this.onVolume),
    ];

    try {
      voiceLog('Listening started', { language: options.language, onDevice });
      ExpoSpeechRecognitionModule.start({
        lang: options.language,
        interimResults: true,
        continuous: true,
        requiresOnDeviceRecognition: onDevice,
        addsPunctuation: true,
        volumeChangeEventOptions: { enabled: true, intervalMillis: LEVEL_INTERVAL_MS },
        androidIntentOptions: { EXTRA_LANGUAGE_MODEL: 'web_search' },
      });
    } catch (error: unknown) {
      voiceError('Listening start failed', error);
      this.handlers.onError?.('Voice mode could not start listening.', 'audio-capture');
      this.cleanup();
      return false;
    }

    return true;
  }

  /** Asks for a final result; listeners stay until the end event. */
  stop(): void {
    if (!this.active || !this.isOwner()) {
      return;
    }

    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      this.cleanup();
    }
  }

  /**
   * If the native recognizer is still active while the reducer is paused,
   * abort it and return the stale native state for diagnostics.
   */
  async reconcilePaused(): Promise<string | null> {
    try {
      const state = await ExpoSpeechRecognitionModule.getStateAsync();

      if (state === 'inactive') {
        return null;
      }

      this.cancel();
      return state;
    } catch {
      return null;
    }
  }

  /** Immediate barge-in/close: no final result, no listeners left. */
  cancel(): void {
    const hadSession = this.subscriptions.length > 0;
    this.cleanup();

    if (hadSession) {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Already stopped.
      }
    }
  }

  private isOwner(): boolean {
    return this.ownerToken !== null && owns('voice', this.ownerToken);
  }

  private cleanup(): void {
    for (const subscription of this.subscriptions) {
      subscription.remove();
    }

    this.subscriptions = [];

    if (this.ownerToken !== null) {
      release('voice', this.ownerToken);
      this.ownerToken = null;
    }

    this.active = false;
  }

  private onResult = (event: ExpoSpeechRecognitionResultEvent): void => {
    if (!this.active || !this.isOwner()) {
      return;
    }

    const text = transcriptOf(event);
    voiceLog('Speech result received', { isFinal: event.isFinal, text });

    if (!text) {
      return;
    }

    if (event.isFinal) {
      if (this.finalized) {
        return;
      }

      this.finalized = true;
      voiceLog('Transcript', { final: text });
      this.handlers.onFinal?.(text);
      return;
    }

    this.handlers.onInterim?.(text);
  };

  private onError = (event: ExpoSpeechRecognitionErrorEvent): void => {
    if (!this.active || !this.isOwner()) {
      return;
    }

    voiceError('Recognition error', { code: event.error, message: event.message });
    this.handlers.onError?.(friendlyVoiceError(event.error, event.message), event.error);
    this.cleanup();
  };

  private onEnd = (): void => {
    if (!this.active || !this.isOwner()) {
      return;
    }

    voiceLog('Listening ended', { unexpected: !this.finalized });
    this.handlers.onEnd?.(!this.finalized);
    this.cleanup();
  };

  private onSpeechEnd = (): void => {
    if (this.active && this.isOwner() && !this.finalized) {
      this.stop();
    }
  };

  private onVolume = (event: { value: number }): void => {
    if (!this.active || !this.isOwner() || !this.handlers.onLevel) {
      return;
    }

    const at = this.now();

    if (at - this.lastLevelAt < LEVEL_INTERVAL_MS) {
      return;
    }

    this.lastLevelAt = at;
    const level = Math.max(0, Math.min(1, (event.value + 2) / 12));
    this.handlers.onLevel(level);
  };
}
