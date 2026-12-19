import { LEVEL_INTERVAL_MS, VoiceSttSession } from './voice-stt-session';

type Listener = (event: any) => void;

const mockListeners = new Map<string, Set<Listener>>();
const mockStart = jest.fn();
const mockStop = jest.fn();
const mockAbort = jest.fn();
const mockRequestPermissions = jest.fn(async () => ({ granted: true }));
const mockSupportsOnDevice = jest.fn(() => true);
const mockIsAvailable = jest.fn(() => true);
const mockGetLocales = jest.fn(async () => ({
  locales: ['en-US'],
  installedLocales: ['en-US'],
}));

jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    addListener: (name: string, listener: Listener) => {
      const listeners = mockListeners.get(name) ?? new Set<Listener>();
      listeners.add(listener);
      mockListeners.set(name, listeners);
      return { remove: () => listeners.delete(listener) };
    },
    start: (...args: unknown[]) => mockStart(...args),
    stop: (...args: unknown[]) => mockStop(...args),
    abort: (...args: unknown[]) => mockAbort(...args),
    requestPermissionsAsync: (...args: unknown[]) => mockRequestPermissions(...args),
    supportsOnDeviceRecognition: (...args: unknown[]) => mockSupportsOnDevice(...args),
    isRecognitionAvailable: (...args: unknown[]) => mockIsAvailable(...args),
    getSupportedLocales: (...args: unknown[]) => mockGetLocales(...args),
  },
}));

function emit(name: string, event: unknown = null): void {
  for (const listener of mockListeners.get(name) ?? []) {
    listener(event);
  }
}

function listenerCount(): number {
  return [...mockListeners.values()].reduce((total, set) => total + set.size, 0);
}

describe('VoiceSttSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListeners.clear();
    mockRequestPermissions.mockResolvedValue({ granted: true });
    mockSupportsOnDevice.mockReturnValue(true);
    mockIsAvailable.mockReturnValue(true);
    mockGetLocales.mockResolvedValue({ locales: ['en-US'], installedLocales: ['en-US'] });
  });

  it('starts continuous, interim, on-device recognition when supported', async () => {
    const session = new VoiceSttSession();

    await expect(
      session.start({ language: 'en-US', preferOnDevice: true, onFinal: jest.fn() })
    ).resolves.toBe(true);

    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({
        lang: 'en-US',
        continuous: true,
        interimResults: true,
        requiresOnDeviceRecognition: true,
        volumeChangeEventOptions: { enabled: true, intervalMillis: LEVEL_INTERVAL_MS },
      })
    );
  });

  it('uses network recognition when the caller does not prefer on-device', async () => {
    const session = new VoiceSttSession();

    await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn() });

    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false })
    );
  });

  it('falls back to network recognition when the language pack is not installed', async () => {
    mockGetLocales.mockResolvedValue({ locales: ['en-US'], installedLocales: [] });
    const session = new VoiceSttSession();

    await session.start({ language: 'en-US', preferOnDevice: true, onFinal: jest.fn() });

    expect(mockStart).toHaveBeenCalledWith(
      expect.objectContaining({ requiresOnDeviceRecognition: false })
    );
  });

  it('reports a missing recognizer before starting', async () => {
    mockIsAvailable.mockReturnValue(false);
    const onError = jest.fn();
    const session = new VoiceSttSession();

    await expect(
      session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn(), onError })
    ).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('not available'), 'service-not-allowed');
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('emits interim and final transcripts, and stops on speech end', async () => {
    const onInterim = jest.fn();
    const onFinal = jest.fn();
    const session = new VoiceSttSession();
    await session.start({ language: 'en-US', preferOnDevice: false, onInterim, onFinal });

    emit('result', { isFinal: false, results: [{ transcript: 'hel' }] });
    emit('speechend');
    emit('result', { isFinal: true, results: [{ transcript: 'hello' }] });

    expect(onInterim).toHaveBeenCalledWith('hel');
    expect(onFinal).toHaveBeenCalledWith('hello');
    expect(mockStop).toHaveBeenCalled();
  });

  it('throttles volume events to about 15 fps', async () => {
    let now = 0;
    const onLevel = jest.fn();
    const session = new VoiceSttSession(() => now);
    await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn(), onLevel });

    emit('volumechange', { value: 8 });
    now = LEVEL_INTERVAL_MS - 1;
    emit('volumechange', { value: 8 });
    now = LEVEL_INTERVAL_MS;
    emit('volumechange', { value: -2 });

    expect(onLevel).toHaveBeenCalledTimes(2);
    expect(onLevel.mock.calls[0][0]).toBeGreaterThan(0);
    expect(onLevel.mock.calls[1][0]).toBe(0);
  });

  it('flags an end that arrives without a final result', async () => {
    const onEnd = jest.fn();
    const session = new VoiceSttSession();
    await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn(), onEnd });

    emit('end');

    expect(onEnd).toHaveBeenCalledWith(true);
  });

  it('does not flag an end after a final result as unexpected', async () => {
    const onEnd = jest.fn();
    const session = new VoiceSttSession();
    await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn(), onEnd });

    emit('result', { isFinal: true, results: [{ transcript: 'done' }] });
    emit('end');

    expect(onEnd).toHaveBeenCalledWith(false);
  });

  it('maps recognizer errors through the shared friendly copy', async () => {
    const onError = jest.fn();
    const session = new VoiceSttSession();
    await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn(), onError });

    emit('error', { error: 'network', message: 'offline' });

    expect(onError).toHaveBeenCalledWith(
      'Speech recognition needs a network connection right now.',
      'network'
    );
    expect(listenerCount()).toBe(0);
  });

  it('cancel removes every listener and aborts', async () => {
    const session = new VoiceSttSession();
    await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn() });

    session.cancel();

    expect(mockAbort).toHaveBeenCalled();
    expect(listenerCount()).toBe(0);
  });

  it('reports denied permission without starting', async () => {
    mockRequestPermissions.mockResolvedValue({ granted: false });
    const onError = jest.fn();
    const session = new VoiceSttSession();

    await expect(
      session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn(), onError })
    ).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('permission'), 'not-allowed');
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('reports blocked permission with a settings action code', async () => {
    mockRequestPermissions.mockResolvedValue({
      granted: false,
      denied: true,
      canAskAgain: false,
    });
    const onError = jest.fn();
    const session = new VoiceSttSession();

    await session.start({ language: 'en-US', preferOnDevice: false, onFinal: jest.fn(), onError });

    expect(onError).toHaveBeenCalledWith(expect.stringContaining('Open settings'), 'permission-blocked');
  });
});
