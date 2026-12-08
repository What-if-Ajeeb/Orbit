import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createStreamBatcher,
  initialChatTurnState,
  isTaskNoticeActionable,
  mapChatError,
  turnReducer,
  type ChatTurnPayload,
} from '@/engine/chat/chat-turn';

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
    expect(mapChatError({ kind: 'provider_unreachable' }).kind).toBe('provider_unreachable');
    expect(mapChatError(new Error('Something odd')).kind).toBe('unknown');
  });

  it('points a missing model at AI Connection and an installed model', () => {
    const failure = mapChatError({
      status: 404,
      message: 'Model or endpoint not found. Check the model name and base URL in Settings → AI.',
    });

    expect(failure.kind).toBe('model_not_found');
    expect(failure.message).toContain('Settings → AI Connection');
    expect(failure.message).toContain('installed model');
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

describe('createStreamBatcher', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces rapid deltas into one update per window', () => {
    vi.useFakeTimers();
    const emit = vi.fn();
    const batcher = createStreamBatcher(emit, 50);

    batcher.append('Hel');
    batcher.append('lo');

    expect(emit).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('Hello');
  });

  it('flushes the final partial text immediately', () => {
    vi.useFakeTimers();
    const emit = vi.fn();
    const batcher = createStreamBatcher(emit, 50);

    batcher.append('Partial');
    batcher.flush();

    expect(emit).toHaveBeenCalledWith('Partial');
    batcher.flush();
    expect(emit).toHaveBeenCalledTimes(1);
  });
});

describe('isTaskNoticeActionable', () => {
  it('hides verified and informational notices', () => {
    expect(
      isTaskNoticeActionable({
        taskId: 'task-1',
        status: 'completed',
        verified: true,
        reason: 'Done',
      })
    ).toBe(false);
    expect(
      isTaskNoticeActionable({
        taskId: 'task-2',
        status: 'cancelled',
        verified: false,
        reason: 'Stopped',
      })
    ).toBe(false);
  });

  it('shows notices that still need a user decision', () => {
    expect(
      isTaskNoticeActionable({
        taskId: 'task-3',
        status: 'needs_review',
        verified: false,
        reason: 'Review this',
      })
    ).toBe(true);
    expect(
      isTaskNoticeActionable({
        taskId: 'task-4',
        status: 'running',
        verified: false,
        reason: 'Blocked by policy',
        hybridState: 'BLOCKED',
      })
    ).toBe(true);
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

  it('waits in saving state before reporting a finished reply', () => {
    const started = turnReducer(initialChatTurnState, { type: 'start', payload });
    const streaming = turnReducer(started, { type: 'stream', text: 'Answer' });
    const taskNotice = {
      taskId: 'task-1',
      status: 'completed' as const,
      verified: false,
      reason: 'Saved after generation.',
    };

    const saving = turnReducer(streaming, { type: 'saving', taskNotice });
    const done = turnReducer(saving, {
      type: 'succeeded',
      taskNotice,
      clearPayload: false,
    });

    expect(saving.status).toBe('saving');
    expect(saving.streamedText).toBe('');
    expect(done.status).toBe('done');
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
