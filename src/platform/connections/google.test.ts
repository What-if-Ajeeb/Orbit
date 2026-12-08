import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  connectGoogle,
  disconnectGoogle,
  getGoogleConnectionState,
  isGoogleConnectionConfigured,
  redactConnectionText,
  sanitizeConnectionMessage,
} from '@/platform/connections/google';
import { ConnectionError } from '@/platform/connections/types';

const mocks = vi.hoisted(() => {
  const store = new Map<string, string>();

  return {
    store,
    getItemAsync: vi.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: vi.fn(async (key: string) => {
      store.delete(key);
    }),
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
    promptAsync: vi.fn(),
    exchangeCodeAsync: vi.fn(),
    refreshAsync: vi.fn(),
    revokeAsync: vi.fn(async () => true),
    makeRedirectUri: vi.fn(() => 'orbit://oauthredirect'),
    makeAuthUrlAsync: vi.fn(async () => 'https://accounts.google.com/auth?redirect_uri=https'),
    authRequestOptions: [] as Record<string, unknown>[],
    promptRedirectUris: [] as string[],
    ResponseType: { Code: 'code' },
  };
});

vi.mock('expo-secure-store', () => ({
  getItemAsync: mocks.getItemAsync,
  setItemAsync: mocks.setItemAsync,
  deleteItemAsync: mocks.deleteItemAsync,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: mocks.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
}));

vi.mock('expo-auth-session', () => ({
  AuthRequest: class {
    codeVerifier = 'pkce-verifier';
    state = 'state-123';
    redirectUri: string;

    constructor(options: Record<string, unknown>) {
      mocks.authRequestOptions.push(options);
      this.redirectUri = String(options.redirectUri);
    }

    makeAuthUrlAsync = mocks.makeAuthUrlAsync;

    promptAsync = vi.fn(async () => {
      mocks.promptRedirectUris.push(this.redirectUri);
      return mocks.promptAsync();
    });
  },
  ResponseType: mocks.ResponseType,
  makeRedirectUri: mocks.makeRedirectUri,
  exchangeCodeAsync: mocks.exchangeCodeAsync,
  refreshAsync: mocks.refreshAsync,
  revokeAsync: mocks.revokeAsync,
}));

const TOKEN_KEY = 'orbit.connection.google.1.gmail.v1';

function okResponse() {
  return {
    ok: true,
    status: 200,
    text: async () => '',
    json: async () => ({}),
  } as Response;
}

describe('Google connections', () => {
  beforeEach(() => {
    mocks.store.clear();
    mocks.authRequestOptions.length = 0;
    mocks.promptRedirectUris.length = 0;
    vi.clearAllMocks();
    delete process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID;
    delete process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID;
    delete process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_URI;
    vi.stubGlobal('fetch', vi.fn(async () => okResponse()));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports a setup state instead of pretending to be connected', async () => {
    expect(isGoogleConnectionConfigured()).toBe(false);

    const state = await getGoogleConnectionState(1, 'gmail', false);

    expect(state.status).toBe('not_configured');
    expect(state.configured).toBe(false);
    expect(state.email).toBeNull();
  });

  it('reports disconnected when no token is stored and OAuth is configured', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';

    const state = await getGoogleConnectionState(1, 'gmail', false);

    expect(state.configured).toBe(true);
    expect(state.status).toBe('disconnected');
  });

  it('reports expired credentials when an old token cannot be refreshed', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';
    mocks.store.set(
      TOKEN_KEY,
      JSON.stringify({
        accessToken: 'old-token',
        refreshToken: null,
        expiresAt: Date.now() - 1000,
        scope: '',
        tokenType: 'Bearer',
        email: 'user@example.com',
        lastError: null,
        updatedAt: Date.now() - 10_000,
      })
    );

    const state = await getGoogleConnectionState(1, 'gmail', false);

    expect(state.status).toBe('expired');
    expect(state.detail).toContain('Reconnect');
  });

  it('exchanges a real authorization code and stores the token only after success', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';
    mocks.promptAsync.mockResolvedValue({
      type: 'success',
      params: { code: 'auth-code-1', state: 'state-123' },
    });
    const idTokenPayload = Buffer.from(JSON.stringify({ email: 'user@example.com' })).toString(
      'base64url'
    );
    mocks.exchangeCodeAsync.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 3600,
      scope: [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.compose',
        'https://www.googleapis.com/auth/gmail.send',
      ].join(' '),
      tokenType: 'Bearer',
      idToken: `header.${idTokenPayload}.signature`,
    });

    const state = await connectGoogle(1, 'gmail');

    expect(state.status).toBe('connected');
    expect(state.email).toBe('user@example.com');
    expect(mocks.authRequestOptions[0]).toMatchObject({
      clientId: 'client.apps.googleusercontent.com',
      redirectUri: 'https://what-if-ajeeb.github.io/Orbit/oauth/callback.html',
      responseType: 'code',
      usePKCE: true,
    });
    expect(mocks.promptRedirectUris).toEqual(['orbit://oauthredirect']);
    expect(mocks.exchangeCodeAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'auth-code-1',
        redirectUri: 'https://what-if-ajeeb.github.io/Orbit/oauth/callback.html',
        extraParams: { code_verifier: 'pkce-verifier' },
      }),
      expect.any(Object)
    );
    expect(mocks.store.get(TOKEN_KEY)).toContain('access-token');
  });

  it('treats a cancelled OAuth prompt as an explicit cancellation', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';
    mocks.promptAsync.mockResolvedValue({ type: 'cancel' });

    await expect(connectGoogle(1, 'gmail')).rejects.toMatchObject({
      kind: 'cancelled',
    } satisfies Partial<ConnectionError>);
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('rejects a callback whose state does not match the request', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';
    mocks.promptAsync.mockResolvedValue({
      type: 'success',
      params: { code: 'auth-code-1', state: 'forged-state' },
    });

    await expect(connectGoogle(1, 'gmail')).rejects.toMatchObject({
      kind: 'unauthorized',
    } satisfies Partial<ConnectionError>);
    expect(mocks.exchangeCodeAsync).not.toHaveBeenCalled();
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('redacts provider errors from the code exchange', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';
    mocks.promptAsync.mockResolvedValue({
      type: 'success',
      params: { code: 'auth-code-1', state: 'state-123' },
    });
    mocks.exchangeCodeAsync.mockRejectedValue(new Error('invalid_grant token=secret-value'));

    const promise = connectGoogle(1, 'gmail');

    await expect(promise).rejects.toMatchObject({
      kind: 'unauthorized',
    } satisfies Partial<ConnectionError>);
    await expect(promise.catch((error: Error) => error.message)).resolves.not.toContain(
      'secret-value'
    );
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('coalesces concurrent refreshes into one provider call', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';
    mocks.store.set(
      TOKEN_KEY,
      JSON.stringify({
        accessToken: 'old-token',
        refreshToken: 'refresh-token',
        expiresAt: Date.now() - 1000,
        scope: [
          'https://www.googleapis.com/auth/gmail.readonly',
          'https://www.googleapis.com/auth/gmail.compose',
          'https://www.googleapis.com/auth/gmail.send',
        ].join(' '),
        tokenType: 'Bearer',
        email: 'user@example.com',
        lastError: null,
        updatedAt: Date.now() - 10_000,
      })
    );
    mocks.refreshAsync.mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                accessToken: 'rotated-token',
                refreshToken: 'rotated-refresh',
                expiresIn: 3600,
                scope: [
                  'https://www.googleapis.com/auth/gmail.readonly',
                  'https://www.googleapis.com/auth/gmail.compose',
                  'https://www.googleapis.com/auth/gmail.send',
                ].join(' '),
              }),
            20
          )
        )
    );

    const [first, second] = await Promise.all([
      getGoogleConnectionState(1, 'gmail', false),
      getGoogleConnectionState(1, 'gmail', false),
    ]);

    expect(mocks.refreshAsync).toHaveBeenCalledTimes(1);
    expect(first.status).toBe('connected');
    expect(second.status).toBe('connected');
    expect(mocks.store.get(TOKEN_KEY)).toContain('rotated-token');
  });

  it('rejects a redirect URI with injected callback parameters', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'other.apps.googleusercontent.com';
    process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_URI = 'https://evil.example/callback?code=forged';

    await expect(connectGoogle(1, 'gmail')).rejects.toMatchObject({
      kind: 'not_configured',
    } satisfies Partial<ConnectionError>);
    expect(mocks.promptAsync).not.toHaveBeenCalled();
  });

  it('revokes and removes the stored token on disconnect', async () => {
    process.env.EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID = 'client.apps.googleusercontent.com';
    mocks.store.set(
      TOKEN_KEY,
      JSON.stringify({
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        expiresAt: Date.now() + 60_000,
        scope: '',
        tokenType: 'Bearer',
        email: null,
        lastError: null,
        updatedAt: Date.now(),
      })
    );

    const result = await disconnectGoogle(1, 'gmail');

    expect(result.revoked).toBe(true);
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('redacts secret-like values from user-visible messages', () => {
    expect(
      sanitizeConnectionMessage('Bearer abc123 token=secret-value password: hunter2')
    ).toBe('Bearer [redacted] token=[redacted] password=[redacted]');
  });

  it('keeps full connection content while redacting secret-like values', () => {
    const body = `Meeting notes ${'x'.repeat(1_000)}\napi_key: super-secret`;
    const redacted = redactConnectionText(body);

    expect(redacted.length).toBeGreaterThan(1_000);
    expect(redacted).toContain('x'.repeat(1_000));
    expect(redacted).toContain('api_key=[redacted]');
    expect(redacted).not.toContain('super-secret');
  });
});
