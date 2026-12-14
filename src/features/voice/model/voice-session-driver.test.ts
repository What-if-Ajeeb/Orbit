import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  VoiceSessionDriver,
  type VoiceListenHandlers,
  type VoiceSpeakHandlers,
} from '@/platform/voice/voice-session-driver';

import { initialVoiceSession, voiceSessionReducer } from './voiceSessionReducer';

const NOW = new Date(2026, 11, 14, 9, 0).getTime();

function setup() {
  const listen = vi.fn();
  const stopListening = vi.fn();
  const cancelListening = vi.fn();
  const speak = vi.fn();
  const stopSpeaking = vi.fn();
  const driver = new VoiceSessionDriver({
    adapters: { listen, stopListening, cancelListening, speak, stopSpeaking },
    initialSession: initialVoiceSession({ now: NOW }),
    reducer: voiceSessionReducer,
    makeEvent: {
      speechFinal: (text, at) => ({ type: 'speechFinal' as const, text, at }),
      ttsDone: (at) => ({ type: 'ttsDone' as const, at }),
      error: (message, at) => ({ type: 'error' as const, message, at }),
    },
    language: 'en-US',
    now: () => NOW,
    echoGuardMs: 400,
  });

  return { cancelListening, driver, listen, speak, stopListening, stopSpeaking };
}

function listenHandlers(listen: ReturnType<typeof vi.fn>, call = 0): VoiceListenHandlers {
  return listen.mock.calls[call][0] as VoiceListenHandlers;
}

function speakHandlers(speak: ReturnType<typeof vi.fn>, call = 0): VoiceSpeakHandlers {
  return speak.mock.calls[call][1] as VoiceSpeakHandlers;
}

describe('VoiceSessionDriver', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs listen -> final -> speak -> listen with a 400ms echo guard', () => {
    const { driver, listen, speak, stopListening } = setup();

    driver.dispatch({ type: 'tapMic', at: NOW });
    expect(driver.getSession().status).toBe('listening');
    expect(listen).toHaveBeenCalledTimes(1);

    listenHandlers(listen).onFinal('Hello');
    expect(driver.getSession().status).toBe('thinking');
    expect(stopListening).toHaveBeenCalled();

    driver.dispatch({ type: 'agentStarted', at: NOW });
    driver.dispatch({ type: 'agentSentence', text: 'One.', at: NOW });
    driver.dispatch({ type: 'agentSentence', text: 'Two.', at: NOW });
    expect(speak).toHaveBeenCalledTimes(2);

    speakHandlers(speak, 0).onDone();
    expect(driver.getSession().status).toBe('speaking');
    speakHandlers(speak, 1).onDone();
    expect(driver.getSession().status).toBe('speaking');

    driver.dispatch({ type: 'agentDone', at: NOW });
    expect(driver.getSession().status).toBe('listening');
    expect(listen).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(399);
    expect(listen).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it('barge-in stops speech and listens immediately', () => {
    const { driver, listen, stopSpeaking } = setup();

    driver.dispatch({ type: 'tapMic', at: NOW });
    listenHandlers(listen).onFinal('Hello');
    driver.dispatch({ type: 'agentSentence', text: 'One.', at: NOW });

    listen.mockClear();
    driver.dispatch({ type: 'bargeIn', at: NOW });

    expect(stopSpeaking).toHaveBeenCalled();
    expect(driver.getSession().status).toBe('listening');
    expect(listen).toHaveBeenCalledTimes(1);
  });

  it('approval pauses the loop', () => {
    const { cancelListening, driver, stopSpeaking } = setup();

    driver.dispatch({ type: 'tapMic', at: NOW });
    driver.dispatch({ type: 'approvalNeeded', at: NOW });

    expect(driver.getSession().status).toBe('paused');
    expect(driver.getSession().awaitingApproval).toBe(true);
    expect(cancelListening).toHaveBeenCalled();
    expect(stopSpeaking).toHaveBeenCalled();
  });

  it('background pauses, foreground does not resume, tap does', () => {
    const { cancelListening, driver, listen } = setup();

    driver.dispatch({ type: 'tapMic', at: NOW });
    driver.dispatch({ type: 'backgrounded', at: NOW });
    expect(driver.getSession().status).toBe('paused');
    expect(cancelListening).toHaveBeenCalled();

    driver.dispatch({ type: 'foregrounded', at: NOW + 1_000 });
    expect(driver.getSession().status).toBe('paused');

    driver.dispatch({ type: 'tapMic', at: NOW + 2_000 });
    expect(driver.getSession().status).toBe('listening');
    expect(listen).toHaveBeenCalledTimes(2);
  });

  it('recognizer error stops both adapters', () => {
    const { cancelListening, driver, listen, stopSpeaking } = setup();

    driver.dispatch({ type: 'tapMic', at: NOW });
    listenHandlers(listen).onError?.('The microphone could not be started.');

    expect(driver.getSession().status).toBe('error');
    expect(cancelListening).toHaveBeenCalled();
    expect(stopSpeaking).toHaveBeenCalled();
  });

  it('closing clears the echo guard', () => {
    const { driver, listen, speak } = setup();

    driver.dispatch({ type: 'tapMic', at: NOW });
    listenHandlers(listen).onFinal('Hello');
    driver.dispatch({ type: 'agentSentence', text: 'One.', at: NOW });
    speakHandlers(speak).onDone();
    driver.dispatch({ type: 'agentDone', at: NOW });
    driver.dispatch({ type: 'close', at: NOW });

    vi.advanceTimersByTime(1_000);
    expect(listen).toHaveBeenCalledTimes(1);
  });
});
