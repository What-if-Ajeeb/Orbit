export const VOICE_IDLE_TIMEOUT_MS = 5 * 60 * 1000;
export const VOICE_BACKGROUND_TIMEOUT_MS = 30 * 1000;
export const VOICE_NO_SPEECH_LIMIT = 2;

export type VoiceSessionStatus =
  | 'idle'
  | 'onboarding'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'paused'
  | 'error';

export type VoiceSessionEvent =
  | { type: 'tapMic'; at?: number }
  | { type: 'speechFinal'; text: string; at?: number }
  | { type: 'noSpeech'; at?: number }
  | { type: 'agentStarted'; at?: number }
  | { type: 'agentSentence'; text: string; at?: number }
  | { type: 'agentDone'; at?: number }
  | { type: 'ttsDone'; at?: number }
  | { type: 'bargeIn'; at?: number }
  | { type: 'close'; at?: number }
  | { type: 'backgrounded'; at: number }
  | { type: 'foregrounded'; at: number }
  | { type: 'error'; message: string; at?: number; code?: string }
  | { type: 'approvalNeeded'; at?: number }
  | { type: 'tick'; now: number };

/** AppState `inactive` (call UI, shade) must not pause a voice session. */
export function voiceAppStateEvent(
  state: string,
  at: number
): VoiceSessionEvent | null {
  if (state === 'background') return { type: 'backgrounded', at };
  if (state === 'active') return { type: 'foregrounded', at };
  return null;
}

export type VoiceSession = {
  status: VoiceSessionStatus;
  noSpeechCount: number;
  pendingSentences: number;
  agentFinished: boolean;
  awaitingApproval: boolean;
  lastActivityAt: number;
  backgroundedAt: number | null;
  error: string | null;
  errorCode: string | null;
};

export function initialVoiceSession(options: {
  now?: number;
  firstRun?: boolean;
} = {}): VoiceSession {
  return {
    status: options.firstRun ? 'onboarding' : 'idle',
    noSpeechCount: 0,
    pendingSentences: 0,
    agentFinished: false,
    awaitingApproval: false,
    lastActivityAt: options.now ?? 0,
    backgroundedAt: null,
    error: null,
    errorCode: null,
  };
}

function touch(session: VoiceSession, at?: number): VoiceSession {
  return at === undefined || at === session.lastActivityAt
    ? session
    : { ...session, lastActivityAt: at };
}

function restartListening(session: VoiceSession, at?: number): VoiceSession {
  return {
    ...touch(session, at),
    status: 'listening',
    noSpeechCount: 0,
    pendingSentences: 0,
    agentFinished: false,
    awaitingApproval: false,
    backgroundedAt: null,
    error: null,
    errorCode: null,
  };
}

function pause(session: VoiceSession, at?: number): VoiceSession {
  return {
    ...touch(session, at),
    status: 'paused',
  };
}

function endSession(session: VoiceSession, at?: number): VoiceSession {
  return {
    ...initialVoiceSession({ now: at ?? session.lastActivityAt }),
    status: 'idle',
  };
}

function expire(session: VoiceSession, now: number): VoiceSession {
  if (
    session.status === 'paused' &&
    session.backgroundedAt !== null &&
    now - session.backgroundedAt >= VOICE_BACKGROUND_TIMEOUT_MS
  ) {
    return endSession(session, now);
  }

  if (now - session.lastActivityAt >= VOICE_IDLE_TIMEOUT_MS) {
    return endSession(session, now);
  }

  return session;
}

/**
 * One pure state machine for the spoken conversation. Illegal state/event
 * pairs are no-ops. Timers are deterministic: the caller dispatches `tick`.
 */
export function voiceSessionReducer(
  session: VoiceSession,
  event: VoiceSessionEvent
): VoiceSession {
  if (event.type === 'tick') {
    return expire(session, event.now);
  }

  if (event.type === 'close') {
    return endSession(session, event.at);
  }

  if (event.type === 'error') {
    return {
      ...touch(session, event.at),
      status: 'error',
      error: event.message,
      errorCode: event.code ?? null,
    };
  }

  if (event.type === 'backgrounded') {
    return {
      ...session,
      status: 'paused',
      backgroundedAt: event.at,
    };
  }

  if (event.type === 'foregrounded') {
    if (
      session.backgroundedAt !== null &&
      event.at - session.backgroundedAt >= VOICE_BACKGROUND_TIMEOUT_MS
    ) {
      return endSession(session, event.at);
    }

    return { ...session, status: 'paused', backgroundedAt: null };
  }

  if (event.type === 'approvalNeeded') {
    return {
      ...touch(session, event.at),
      status: 'paused',
      awaitingApproval: true,
    };
  }

  switch (event.type) {
    case 'tapMic':
      if (
        session.status === 'idle' ||
        session.status === 'onboarding' ||
        session.status === 'paused' ||
        session.status === 'error'
      ) {
        return restartListening(session, event.at);
      }

      if (session.status === 'speaking') {
        return restartListening(session, event.at);
      }

      if (session.status === 'listening') {
        return pause(session, event.at);
      }

      return session;

    case 'speechFinal':
      return session.status === 'listening'
        ? {
            ...touch(session, event.at),
            status: 'thinking',
            noSpeechCount: 0,
          }
        : session;

    case 'noSpeech':
      if (session.status !== 'listening') {
        return session;
      }

      if (session.noSpeechCount + 1 >= VOICE_NO_SPEECH_LIMIT) {
        return {
          ...touch(session, event.at),
          status: 'paused',
          noSpeechCount: VOICE_NO_SPEECH_LIMIT,
        };
      }

      return {
        ...touch(session, event.at),
        noSpeechCount: session.noSpeechCount + 1,
      };

    case 'agentStarted':
      return session.status === 'thinking' || session.status === 'listening'
        ? { ...touch(session, event.at), status: 'thinking' }
        : session;

    case 'agentSentence':
      return session.status === 'thinking' || session.status === 'speaking'
        ? {
            ...touch(session, event.at),
            status: 'speaking',
            pendingSentences: session.pendingSentences + 1,
            agentFinished: false,
          }
        : session;

    case 'agentDone':
      if (
        (session.status === 'thinking' || session.status === 'speaking') &&
        session.pendingSentences === 0
      ) {
        return restartListening(session, event.at);
      }

      return session.status === 'thinking' || session.status === 'speaking'
        ? { ...touch(session, event.at), status: 'speaking', agentFinished: true }
        : session;

    case 'ttsDone': {
      if (session.status !== 'speaking') {
        return session;
      }

      const pendingSentences = Math.max(0, session.pendingSentences - 1);

      if (pendingSentences === 0 && session.agentFinished) {
        return restartListening(session, event.at);
      }

      return { ...touch(session, event.at), pendingSentences };
    }

    case 'bargeIn':
      return session.status === 'speaking' ? restartListening(session, event.at) : session;

    default:
      return session;
  }
}
