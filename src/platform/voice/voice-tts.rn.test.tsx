import * as Speech from 'expo-speech';

import { doneTimeoutFor, VoiceTtsQueue } from './voice-tts';

const mockSpeak = jest.fn();

jest.mock('expo-speech', () => ({
  speak: (...args: unknown[]) => mockSpeak(...args),
  stop: jest.fn(async () => undefined),
  pause: jest.fn(async () => undefined),
  resume: jest.fn(async () => undefined),
  getAvailableVoicesAsync: jest.fn(async () => [
    { identifier: 'en-us', name: 'en-us', quality: 'Default', language: 'en-US' },
  ]),
}));

type SpeakOptions = {
  onDone?: () => void;
  onStopped?: () => void;
  onError?: (error: Error) => void;
};

function optionsAt(index: number): SpeakOptions {
  return mockSpeak.mock.calls[index][1] as SpeakOptions;
}

describe('VoiceTtsQueue', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockSpeak.mockReset();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('speaks one sentence at a time, in order', () => {
    const onSentenceStart = jest.fn();
    const onSentenceDone = jest.fn();
    const onQueueEmpty = jest.fn();
    const queue = new VoiceTtsQueue({ onSentenceStart, onSentenceDone, onQueueEmpty });

    queue.enqueue('One.');
    queue.enqueue('Two.');

    expect(mockSpeak).toHaveBeenCalledTimes(1);
    expect(mockSpeak.mock.calls[0][0]).toBe('One.');
    expect(onSentenceStart).toHaveBeenLastCalledWith('One.');

    optionsAt(0).onDone?.();

    expect(mockSpeak).toHaveBeenCalledTimes(2);
    expect(mockSpeak.mock.calls[1][0]).toBe('Two.');
    expect(onSentenceDone).toHaveBeenLastCalledWith('One.');

    optionsAt(1).onDone?.();

    expect(onQueueEmpty).toHaveBeenCalledTimes(1);
    expect(queue.pending()).toBe(0);
  });

  it('never speaks the same sentence twice in a row', () => {
    const queue = new VoiceTtsQueue();

    queue.enqueue('One.');
    queue.enqueue('One.');

    expect(mockSpeak).toHaveBeenCalledTimes(1);
  });

  it('clears the queue and ignores the old callbacks on barge-in', () => {
    const onSentenceDone = jest.fn();
    const queue = new VoiceTtsQueue({ onSentenceDone });

    queue.enqueue('One.');
    queue.enqueue('Two.');
    queue.stop();

    expect(queue.pending()).toBe(0);
    expect(Speech.stop).toHaveBeenCalled();

    optionsAt(0).onDone?.();
    expect(mockSpeak).toHaveBeenCalledTimes(1);
    expect(onSentenceDone).not.toHaveBeenCalled();
  });

  it('advances when a platform never calls onDone', () => {
    const queue = new VoiceTtsQueue();

    queue.enqueue('One.');
    queue.enqueue('Two.');

    jest.advanceTimersByTime(doneTimeoutFor('One.') - 1);
    expect(mockSpeak).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    expect(mockSpeak).toHaveBeenCalledTimes(2);
  });

  it('reports an error and empties the queue', () => {
    const onError = jest.fn();
    const queue = new VoiceTtsQueue({ onError });

    queue.enqueue('One.');
    queue.enqueue('Two.');
    optionsAt(0).onError?.(new Error('tts failed'));

    expect(onError).toHaveBeenCalledWith(new Error('tts failed'));
    expect(queue.pending()).toBe(0);
  });

  it('prepares a language that exists in the installed voices', async () => {
    const queue = new VoiceTtsQueue({}, { language: 'xx-XX' });

    await queue.prepare();
    queue.enqueue('Hello.');

    expect(mockSpeak.mock.calls[0][1]).toMatchObject({ language: 'en-US' });
  });

  it('fails clearly when no speech voice is installed', async () => {
    (Speech.getAvailableVoicesAsync as unknown as jest.Mock).mockResolvedValueOnce([]);
    const queue = new VoiceTtsQueue();

    await expect(queue.prepare()).rejects.toThrow('No speech voice');
  });

  it('reports unsupported pause/resume instead of throwing', async () => {
    (Speech.pause as jest.Mock).mockRejectedValueOnce(new Error('not supported'));
    const queue = new VoiceTtsQueue();

    await expect(queue.pause()).resolves.toBe(false);
    await expect(queue.resume()).resolves.toBe(true);
  });
});
