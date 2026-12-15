export const ECHO_GUARD_MS = 400;

export type DriverSessionLike = {
  status: string;
  awaitingApproval: boolean;
};

export type DriverEventLike = { type: string; text?: string };

export type VoiceListenHandlers = {
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string, code?: string) => void;
  onEnd?: (unexpected: boolean) => void;
};

export type VoiceSpeakHandlers = {
  onDone: () => void;
  onError: (error: Error) => void;
};

/** Small injected port so the driver stays pure TypeScript. */
export type VoiceDriverAdapters = {
  listen: (
    options: VoiceListenHandlers & { language: string; preferOnDevice: boolean }
  ) => void;
  stopListening: () => void;
  cancelListening: () => void;
  speak: (sentence: string, handlers: VoiceSpeakHandlers) => void;
  stopSpeaking: () => void;
};

export type VoiceDriverOptions<
  State extends DriverSessionLike,
  Event extends DriverEventLike,
> = {
  adapters: VoiceDriverAdapters;
  initialSession: State;
  reducer: (session: State, event: Event) => State;
  makeEvent: {
    speechFinal: (text: string, at: number) => Event;
    ttsDone: (at: number) => Event;
    error: (message: string, at: number, code?: string) => Event;
  };
  language: string;
  preferOnDevice?: boolean;
  now?: () => number;
  echoGuardMs?: number;
  onSession?: (session: State) => void;
  /** Diagnostics only; never receives transcripts in the voice screen log. */
  onEvent?: (event: Event) => void;
  onInterim?: (text: string) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string) => void;
};

/**
 * Connects a pure session reducer to injected STT/TTS adapters. No React and no
 * native imports; V3 supplies the real adapters and the V1 reducer.
 */
export class VoiceSessionDriver<
  State extends DriverSessionLike,
  Event extends DriverEventLike,
> {
  private session: State;
  private echoTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly now: () => number;
  private readonly echoGuardMs: number;

  constructor(private readonly options: VoiceDriverOptions<State, Event>) {
    this.now = options.now ?? Date.now;
    this.echoGuardMs = options.echoGuardMs ?? ECHO_GUARD_MS;
    this.session = options.initialSession;
  }

  getSession(): State {
    return this.session;
  }

  dispatch(event: Event): State {
    const previous = this.session;
    this.applyBeforeTransition(previous, event);
    const next = this.options.reducer(previous, event);
    this.session = next;
    this.options.onEvent?.(event);
    this.applyAfterTransition(previous, next, event);
    this.options.onSession?.(next);
    return next;
  }

  private applyBeforeTransition(previous: State, event: Event): void {
    if (event.type === 'close' || event.type === 'backgrounded' || event.type === 'error') {
      this.clearEcho();
    }

    if (
      event.type === 'bargeIn' ||
      (event.type === 'tapMic' && previous.status === 'speaking')
    ) {
      this.clearEcho();
      this.options.adapters.stopSpeaking();
    }

    if (event.type === 'approvalNeeded') {
      this.clearEcho();
      this.options.adapters.stopSpeaking();
      this.options.adapters.cancelListening();
    }
  }

  private applyAfterTransition(previous: State, next: State, event: Event): void {
    if (next.status === 'listening' && previous.status !== 'listening') {
      const explicit = event.type === 'bargeIn' || event.type === 'tapMic';
      const afterSpeech = event.type === 'ttsDone' || previous.status === 'speaking';

      if (!explicit && afterSpeech) {
        this.scheduleListening();
      } else {
        this.startListening();
      }
    }

    if (previous.status === 'listening' && next.status !== 'listening') {
      if (next.status === 'paused' || next.status === 'error' || next.status === 'idle') {
        this.options.adapters.cancelListening();
      } else {
        this.options.adapters.stopListening();
      }
    }

    if (event.type === 'agentSentence') {
      this.speak(event.text ?? '');
    }

    if (event.type === 'close') {
      this.clearEcho();
      this.options.adapters.stopSpeaking();
      this.options.adapters.cancelListening();
    }

    if (event.type === 'backgrounded' || event.type === 'error') {
      this.clearEcho();
      this.options.adapters.stopSpeaking();
      this.options.adapters.cancelListening();
    }
  }

  private startListening(): void {
    this.options.adapters.listen({
      language: this.options.language,
      preferOnDevice: this.options.preferOnDevice === true,
      onInterim: this.options.onInterim,
      onFinal: (text) =>
        this.dispatch(this.options.makeEvent.speechFinal(text, this.now())),
      onLevel: this.options.onLevel,
      onError: (message, code) =>
        this.dispatch(this.options.makeEvent.error(message, this.now(), code)),
      onEnd: (unexpected) => {
        if (unexpected) {
          this.dispatch(
            this.options.makeEvent.error(
              'Listening ended. Tap to try again.',
              this.now(),
              'no-speech'
            )
          );
        }
      },
    });
  }

  private speak(sentence: string): void {
    if (!sentence) {
      return;
    }

    this.options.adapters.speak(sentence, {
      onDone: () => this.dispatch(this.options.makeEvent.ttsDone(this.now())),
      onError: (error) =>
        this.dispatch(this.options.makeEvent.error(error.message, this.now())),
    });
  }

  private scheduleListening(): void {
    this.clearEcho();
    this.echoTimer = setTimeout(() => {
      this.echoTimer = null;
      if (this.session.status === 'listening') {
        this.startListening();
      }
    }, this.echoGuardMs);
  }

  private clearEcho(): void {
    if (this.echoTimer) {
      clearTimeout(this.echoTimer);
      this.echoTimer = null;
    }
  }
}
