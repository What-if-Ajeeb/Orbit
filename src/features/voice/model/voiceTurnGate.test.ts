import { describe, expect, it } from 'vitest';

import { initialVoiceSession, voiceSessionReducer } from './voiceSessionReducer';
import { VoiceTurnGate } from './voiceTurnGate';

describe('VoiceTurnGate', () => {
  it('sends immediately when no turn is active', () => {
    const gate = new VoiceTurnGate();

    expect(gate.request('Hello', false)).toBe('send');
    expect(gate.hasPending()).toBe(false);
  });

  it('queues while active and releases after the turn settles', () => {
    const gate = new VoiceTurnGate();

    expect(gate.request('Add a meeting', true)).toBe('queued');
    expect(gate.hasPending()).toBe(true);
    expect(gate.takeOnSettle(true)).toBeNull();
    expect(gate.takeOnSettle(false)).toBe('Add a meeting');
    expect(gate.hasPending()).toBe(false);
  });

  it('keeps both utterances instead of dropping the second', () => {
    const gate = new VoiceTurnGate();

    gate.request('First', true);
    gate.request('Second', true);

    expect(gate.takeOnSettle(false)).toBe('First Second');
  });

  it('clears on close', () => {
    const gate = new VoiceTurnGate();
    gate.request('Lost?', true);
    gate.clear();

    expect(gate.takeOnSettle(false)).toBeNull();
  });
});

describe('overlap reproduction', () => {
  it('moves to thinking before the turn can reject, then keeps the transcript', () => {
    let session = voiceSessionReducer(initialVoiceSession(), {
      type: 'tapMic',
      at: 1,
    });

    expect(session.status).toBe('listening');

    // The reducer enters thinking as soon as the final result arrives.
    session = voiceSessionReducer(session, {
      type: 'speechFinal',
      text: 'Add a meeting',
      at: 2,
    });
    expect(session.status).toBe('thinking');

    // The active turn would make useChatTurn.run() return here.
    const gate = new VoiceTurnGate();
    expect(gate.request('Add a meeting', true)).toBe('queued');

    // Once the old turn settles the transcript is still available to send.
    expect(gate.takeOnSettle(false)).toBe('Add a meeting');
  });
});
