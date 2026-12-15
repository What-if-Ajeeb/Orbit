import { describe, expect, it } from 'vitest';

import {
  VOICE_BACKGROUND_TIMEOUT_MS,
  VOICE_IDLE_TIMEOUT_MS,
  initialVoiceSession,
  voiceAppStateEvent,
  voiceSessionReducer,
  type VoiceSession,
  type VoiceSessionEvent,
  type VoiceSessionStatus,
} from './voiceSessionReducer';

const NOW = new Date(2026, 11, 14, 9, 0).getTime();

const STATUSES: VoiceSessionStatus[] = [
  'idle',
  'onboarding',
  'listening',
  'thinking',
  'speaking',
  'paused',
  'error',
];

const EVENTS: VoiceSessionEvent[] = [
  { type: 'tapMic', at: NOW },
  { type: 'speechFinal', text: 'hello', at: NOW },
  { type: 'noSpeech', at: NOW },
  { type: 'agentStarted', at: NOW },
  { type: 'agentSentence', text: 'One.', at: NOW },
  { type: 'agentDone', at: NOW },
  { type: 'ttsDone', at: NOW },
  { type: 'bargeIn', at: NOW },
  { type: 'close', at: NOW },
  { type: 'backgrounded', at: NOW },
  { type: 'foregrounded', at: NOW },
  { type: 'error', message: 'boom', at: NOW },
  { type: 'approvalNeeded', at: NOW },
  { type: 'tick', now: NOW },
];

function session(status: VoiceSessionStatus): VoiceSession {
  return {
    ...initialVoiceSession({ now: NOW }),
    status,
    pendingSentences: status === 'speaking' ? 1 : 0,
    agentFinished: status === 'speaking',
    awaitingApproval: false,
    backgroundedAt: status === 'paused' ? NOW - 1_000 : null,
  };
}

describe('voiceSessionReducer exhaustive surface', () => {
  it.each(STATUSES.flatMap((status) => EVENTS.map((event) => [status, event] as const)))(
    '%s + %s has a defined result',
    (status, event) => {
      const next = voiceSessionReducer(session(status), event);

      expect(STATUSES).toContain(next.status);
    }
  );

  it('leaves illegal pairs untouched', () => {
    const current = session('idle');

    expect(voiceSessionReducer(current, { type: 'speechFinal', text: 'x', at: NOW })).toBe(
      current
    );
    expect(voiceSessionReducer(current, { type: 'ttsDone', at: NOW })).toBe(current);
  });
});

describe('voiceSessionReducer conversation loop', () => {
  it('starts listening on tap and sends a final transcript to thinking', () => {
    const listening = voiceSessionReducer(
      initialVoiceSession({ now: NOW }),
      { type: 'tapMic', at: NOW }
    );

    expect(listening.status).toBe('listening');
    expect(
      voiceSessionReducer(listening, { type: 'speechFinal', text: 'Hello', at: NOW + 1 })
        .status
    ).toBe('thinking');
  });

  it('moves from thinking through speaking back to listening', () => {
    let current = session('thinking');

    current = voiceSessionReducer(current, { type: 'agentSentence', text: 'One.', at: NOW });
    expect(current.status).toBe('speaking');
    expect(current.pendingSentences).toBe(1);

    current = voiceSessionReducer(current, { type: 'agentDone', at: NOW });
    expect(current.agentFinished).toBe(true);

    current = voiceSessionReducer(current, { type: 'ttsDone', at: NOW });
    expect(current.status).toBe('listening');
  });

  it('returns to listening when the agent finishes without speaking', () => {
    expect(voiceSessionReducer(session('thinking'), { type: 'agentDone', at: NOW }).status).toBe(
      'listening'
    );
  });

  it('returns to listening when agentDone arrives after the last sentence finished', () => {
    const speaking = { ...session('speaking'), pendingSentences: 0, agentFinished: false };

    expect(voiceSessionReducer(speaking, { type: 'agentDone', at: NOW }).status).toBe(
      'listening'
    );
  });

  it('barge-in stops speaking and starts listening', () => {
    expect(voiceSessionReducer(session('speaking'), { type: 'bargeIn', at: NOW }).status).toBe(
      'listening'
    );
    expect(voiceSessionReducer(session('speaking'), { type: 'tapMic', at: NOW }).status).toBe(
      'listening'
    );
  });
});

describe('voiceAppStateEvent', () => {
  it('ignores inactive and maps background/active', () => {
    expect(voiceAppStateEvent('inactive', NOW)).toBeNull();
    expect(voiceAppStateEvent('background', NOW)).toEqual({ type: 'backgrounded', at: NOW });
    expect(voiceAppStateEvent('active', NOW)).toEqual({ type: 'foregrounded', at: NOW });
  });
});

describe('voiceSessionReducer pauses and limits', () => {
  it('pauses after two no-speech results instead of erroring', () => {
    let current = session('listening');

    current = voiceSessionReducer(current, { type: 'noSpeech', at: NOW });
    expect(current.status).toBe('listening');
    expect(current.noSpeechCount).toBe(1);

    current = voiceSessionReducer(current, { type: 'noSpeech', at: NOW });
    expect(current.status).toBe('paused');
    expect(current.noSpeechCount).toBe(2);
    expect(current.error).toBeNull();
  });

  it('pauses for approval and resumes only on an explicit tap', () => {
    let current = voiceSessionReducer(session('thinking'), {
      type: 'approvalNeeded',
      at: NOW,
    });

    expect(current.status).toBe('paused');
    expect(current.awaitingApproval).toBe(true);

    current = voiceSessionReducer(current, { type: 'foregrounded', at: NOW + 1_000 });
    expect(current.status).toBe('paused');

    current = voiceSessionReducer(current, { type: 'tapMic', at: NOW + 2_000 });
    expect(current.status).toBe('listening');
    expect(current.awaitingApproval).toBe(false);
  });

  it('pauses on background and never auto-resumes on foreground', () => {
    let current = voiceSessionReducer(session('listening'), {
      type: 'backgrounded',
      at: NOW,
    });

    expect(current.status).toBe('paused');

    current = voiceSessionReducer(current, {
      type: 'foregrounded',
      at: NOW + VOICE_BACKGROUND_TIMEOUT_MS - 1,
    });
    expect(current.status).toBe('paused');

    current = voiceSessionReducer(current, { type: 'tapMic', at: NOW + 20_000 });
    expect(current.status).toBe('listening');
  });

  it('ends the session after thirty seconds in the background', () => {
    const paused = voiceSessionReducer(session('listening'), {
      type: 'backgrounded',
      at: NOW,
    });

    expect(
      voiceSessionReducer(paused, { type: 'tick', now: NOW + VOICE_BACKGROUND_TIMEOUT_MS - 1 })
        .status
    ).toBe('paused');
    expect(
      voiceSessionReducer(paused, { type: 'tick', now: NOW + VOICE_BACKGROUND_TIMEOUT_MS }).status
    ).toBe('idle');
    expect(
      voiceSessionReducer(paused, {
        type: 'foregrounded',
        at: NOW + VOICE_BACKGROUND_TIMEOUT_MS,
      }).status
    ).toBe('idle');
  });

  it('ends the session after five minutes without speech', () => {
    const listening = session('listening');

    expect(
      voiceSessionReducer(listening, { type: 'tick', now: NOW + VOICE_IDLE_TIMEOUT_MS - 1 })
        .status
    ).toBe('listening');
    expect(
      voiceSessionReducer(listening, { type: 'tick', now: NOW + VOICE_IDLE_TIMEOUT_MS }).status
    ).toBe('idle');
  });

  it('ends on close from any active state', () => {
    for (const status of STATUSES) {
      expect(voiceSessionReducer(session(status), { type: 'close', at: NOW }).status).toBe(
        'idle'
      );
    }
  });
});
