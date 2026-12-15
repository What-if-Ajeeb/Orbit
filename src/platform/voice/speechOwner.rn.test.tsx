/* eslint-disable @typescript-eslint/no-require-imports */
/* eslint-disable react-hooks/immutability */
import { act, render } from '@testing-library/react-native';
import React from 'react';

import { useVoiceInput, type VoiceInput } from './voice-input';
import { release } from './speechOwner';
import { VoiceSttSession } from './voice-stt-session';

type Listener = (event: any) => void;

const mockListeners = new Map<string, Set<Listener>>();
const mockStart = jest.fn();
const mockStop = jest.fn();
const mockAbort = jest.fn();
const mockRequestPermissions = jest.fn(async () => ({ granted: true }));
const mockIsAvailable = jest.fn(() => true);
const mockSupportsOnDevice = jest.fn(() => true);
const mockGetLocales = jest.fn(async () => ({
  locales: ['en-US'],
  installedLocales: ['en-US'],
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    addListener: (name: string, listener: Listener) => {
      const set = mockListeners.get(name) ?? new Set<Listener>();
      set.add(listener);
      mockListeners.set(name, set);
      return { remove: () => set.delete(listener) };
    },
    start: (...args: unknown[]) => mockStart(...args),
    stop: (...args: unknown[]) => mockStop(...args),
    abort: (...args: unknown[]) => mockAbort(...args),
    requestPermissionsAsync: (...args: unknown[]) => mockRequestPermissions(...args),
    isRecognitionAvailable: (...args: unknown[]) => mockIsAvailable(...args),
    supportsOnDeviceRecognition: (...args: unknown[]) => mockSupportsOnDevice(...args),
    getSupportedLocales: (...args: unknown[]) => mockGetLocales(...args),
    getStateAsync: async () => 'inactive',
  },
  useSpeechRecognitionEvent: (name: string, listener: Listener) => {
    const ReactModule = require('react');
    ReactModule.useEffect(() => {
      const set = mockListeners.get(name) ?? new Set<Listener>();
      set.add(listener);
      mockListeners.set(name, set);
      return () => set.delete(listener);
    }, [listener, name]);
  },
}));

const state: { hook: VoiceInput | null } = { hook: null };
const onDraft = jest.fn();

function Harness() {
  state.hook = useVoiceInput(onDraft);
  return null;
}

function current(): VoiceInput {
  if (!state.hook) throw new Error('voice hook missing');
  return state.hook;
}

async function emit(name: string, event: unknown = null): Promise<void> {
  await act(async () => {
    for (const listener of mockListeners.get(name) ?? []) {
      listener(event);
    }
  });
}

describe('one speech recognizer owner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onDraft.mockClear();
    mockListeners.clear();
  });

  afterEach(() => {
    release('dictation');
    release('voice');
  });

  it('keeps voice results out of the dictation draft', async () => {
    await render(<Harness />);

    await act(async () => {
      await current().start('Before');
    });
    await emit('result', { isFinal: false, results: [{ transcript: 'world' }] });
    expect(onDraft).toHaveBeenLastCalledWith('Before world');

    const onFinal = jest.fn();
    const session = new VoiceSttSession();
    await act(async () => {
      await session.start({ language: 'en-US', preferOnDevice: false, onFinal });
    });

    onDraft.mockClear();
    await emit('result', { isFinal: true, results: [{ transcript: 'voice words' }] });
    await emit('error', { error: 'network', message: 'offline' });
    await emit('end');

    expect(onFinal).toHaveBeenCalledWith('voice words');
    expect(onDraft).not.toHaveBeenCalled();

    session.cancel();

    await act(async () => {
      await current().start('After');
    });
    await emit('result', { isFinal: true, results: [{ transcript: 'more' }] });
    expect(onDraft).toHaveBeenLastCalledWith('After more');
  });

  it('aborts the other owner and restores the pre-dictation draft', async () => {
    await render(<Harness />);

    await act(async () => {
      await current().start('Original');
    });
    await emit('result', { isFinal: false, results: [{ transcript: ' interim' }] });
    expect(onDraft).toHaveBeenLastCalledWith('Original interim');

    const session = new VoiceSttSession();
    await act(async () => {
      await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn() });
    });

    expect(mockAbort).toHaveBeenCalled();

    await act(async () => {
      current().cancel(true);
    });
    expect(onDraft).toHaveBeenLastCalledWith('Original');

    session.cancel();
    expect(mockAbort).toHaveBeenCalled();
  });
});
