import { describe, expect, it } from 'vitest';

import {
  initialChatTurnState,
  mapChatError,
  turnReducer,
  type ChatTurnPayload,
} from './chat-turn';

const payload: ChatTurnPayload = {
  text: 'Explain this',
  attachments: [],
};

describe('mapChatError', () => {
  it('maps common provider and storage failures to plain language', () => {
    expect(mapChatError(new Error('Failed to fetch')).kind).toBe('offline');
    expect(mapChatError({ status: 401 }).kind).toBe('invalid_key');
    expect(mapChatError({ status: 429 }).kind).toBe('rate_limited');
    expect(mapChatError({ code: 'timeout' }).kind).toBe('timeout');
    expect(mapChatError(new Error('SQLite: cannot start a transaction')).kind).toBe('storage');
    expect(mapChatError(new Error('Something odd')).kind).toBe('unknown');
  });

  it('never exposes raw SQLite text or stack traces', () => {
    const failure = mapChatError(new Error('sqlite transaction failed'));

    expect(failure.message).toBe("Couldn't save this message. Try again.");
    expect(failure.details).toBeUndefined();
  });

  it('keeps sanitized provider text behind the details field', () => {
    const failure = mapChatError(new Error('Provider said: bad request\nstack_trace_here'));

    expect(failure.details).toBe('Provider said: bad request stack_trace_here');
    expect(failure.details).not.toContain('\n');
  });
});

describe('turnReducer', () => {
  it('moves from sending to streaming and keeps partial text on failure', () => {
    const started = turnReducer(initialChatTurnState, { type: 'start', payload });
    const streaming = turnReducer(started, { type: 'stream', text: 'Partial answer' });
    const failure = mapChatError(new Error('Failed to fetch'), 42);
    const failed = turnReducer(streaming, { type: 'failed', failure });

    expect(started.status).toBe('sending');
    expect(streaming.status).toBe('streaming');
    expect(failed.status).toBe('failed');
    expect(failed.streamedText).toBe('Partial answer');
    expect(failed.failure).toEqual(failure);
    expect(failed.payload).toEqual(payload);
  });

  it('keeps the original payload so retry does not create a new user message', () => {
    const started = turnReducer(initialChatTurnState, { type: 'start', payload });
    const failed = turnReducer(started, {
      type: 'failed',
      failure: mapChatError(new Error('Failed to fetch'), 42),
    });
    const retried = turnReducer(failed, { type: 'start', payload: failed.payload! });

    expect(failed.payload).toEqual(payload);
    expect(retried.payload).toEqual(payload);
    expect(retried.status).toBe('sending');
  });

  it('retains partial text when the user stops the turn', () => {
    const streaming = turnReducer(initialChatTurnState, { type: 'start', payload });
    const withText = turnReducer(streaming, { type: 'stream', text: 'Half answer' });
    const stopped = turnReducer(withText, {
      type: 'stopped',
      taskNotice: {
        taskId: 'task-1',
        status: 'cancelled',
        verified: false,
        reason: 'Stopped before completion. No completion was verified.',
      },
    });

    expect(stopped.status).toBe('stopped');
    expect(stopped.streamedText).toBe('Half answer');
    expect(stopped.taskNotice?.status).toBe('cancelled');
  });

  it('clears retry state only after a verified turn', () => {
    const started = turnReducer(initialChatTurnState, { type: 'start', payload });
    const taskNotice = {
      taskId: 'task-1',
      status: 'completed' as const,
      verified: true,
      reason: 'Done',
    };

    const verified = turnReducer(started, {
      type: 'succeeded',
      taskNotice,
      clearPayload: true,
    });
    const unverified = turnReducer(started, {
      type: 'succeeded',
      taskNotice: { ...taskNotice, verified: false },
      clearPayload: false,
    });

    expect(verified.status).toBe('done');
    expect(verified.payload).toBeNull();
    expect(unverified.payload).toEqual(payload);
  });
});
