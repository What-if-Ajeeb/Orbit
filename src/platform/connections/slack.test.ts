import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  connectSlack,
  disconnectSlack,
  getSlackConnectionState,
  isSlackConnectionConfigured,
  slackApiJson,
} from '@/platform/connections/slack';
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
    makeRedirectUri: vi.fn(() => 'orbit://oauthredirect'),
    makeAuthUrlAsync: vi.fn(async () => 'https://slack.com/auth?redirect_uri=https'),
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
}));

const TOKEN_KEY = 'orbit.connection.slack.1.v1';

function jsonResponse(data: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => data,
  } as Response;
}

function storedToken(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    expiresAt: Date.now() + 600_000,
    scope: 'channels:read',
    email: 'Slack user U123',
    teamId: 'T123',
    lastError: null,
    updatedAt: Date.now(),
    ...overrides,
  });
}

describe('Slack connections', () => {
  beforeEach(() => {
    mocks.store.clear();
    mocks.authRequestOptions.length = 0;
    mocks.promptRedirectUris.length = 0;
    vi.clearAllMocks();
    delete process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID;
    delete process.env.EXPO_PUBLIC_SLACK_REDIRECT_URI;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);

        if (url.includes('auth.revoke')) {
          return jsonResponse({ ok: true, revoked: true });
        }

        if (url.includes('conversations.list')) {
          return jsonResponse({
            ok: true,
            channels: [{ id: 'C1', name: 'general', is_archived: false }],
            response_metadata: { next_cursor: '' },
          });
        }

        return jsonResponse({ ok: true, user: 'grace', team_id: 'T123' });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports a setup state instead of pretending to be connected', async () => {
    expect(isSlackConnectionConfigured()).toBe(false);

    const state = await getSlackConnectionState(1, false);

    expect(state).toMatchObject({
      id: 'slack',
      provider: 'slack',
      status: 'not_configured',
      configured: false,
      email: null,
    });
  });

  it('exchanges a PKCE code for a verified user token with only channels:read', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.promptAsync.mockResolvedValue({
      type: 'success',
      params: { code: 'auth-code-1', state: 'state-123' },
    });
    mocks.exchangeCodeAsync.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 43_200,
      scope: 'channels:read',
      tokenType: 'user',
      rawResponse: {
        ok: true,
        access_token: 'access-token',
        authed_user: { id: 'U123', scope: 'channels:read' },
        team: { id: 'T123' },
      },
    });

    const state = await connectSlack(1);

    expect(state.status).toBe('connected');
    expect(state.scopes).toEqual(['channels:read']);
    expect(state.email).toBe('Slack user U123');
    expect(mocks.authRequestOptions[0]).toMatchObject({
      clientId: '123.456',
      redirectUri: 'https://what-if-ajeeb.github.io/Orbit/oauth/callback.html',
      responseType: 'code',
      usePKCE: true,
      scopes: [],
      extraParams: { user_scope: 'channels:read' },
    });
    expect(mocks.authRequestOptions[0].extraParams).not.toMatchObject({
      user_scope: expect.stringContaining('history'),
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

  it('rejects a callback whose state does not match the request', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.promptAsync.mockResolvedValue({
      type: 'success',
      params: { code: 'auth-code-1', state: 'forged-state' },
    });

    await expect(connectSlack(1)).rejects.toMatchObject({
      kind: 'unauthorized',
    } satisfies Partial<ConnectionError>);
    expect(mocks.exchangeCodeAsync).not.toHaveBeenCalled();
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('rejects a callback with no state parameter', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.promptAsync.mockResolvedValue({
      type: 'success',
      params: { code: 'auth-code-1' },
    });

    await expect(connectSlack(1)).rejects.toMatchObject({
      kind: 'unauthorized',
    } satisfies Partial<ConnectionError>);
    expect(mocks.exchangeCodeAsync).not.toHaveBeenCalled();
  });

  it('removes a stored token when Slack does not verify it', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.promptAsync.mockResolvedValue({
      type: 'success',
      params: { code: 'auth-code-1', state: 'state-123' },
    });
    mocks.exchangeCodeAsync.mockResolvedValue({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresIn: 43_200,
      scope: 'channels:read',
    });
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ ok: false, error: 'invalid_auth' }));

    await expect(connectSlack(1)).rejects.toMatchObject({ kind: 'expired' });
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('redacts Slack token prefixes from provider error details', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.store.set(TOKEN_KEY, storedToken());
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ ok: false, error: 'invalid_auth xoxp-secret' })
    );

    const state = await getSlackConnectionState(1, true);

    expect(state.status).toBe('expired');
    expect(state.detail).not.toContain('xoxp-secret');
    expect(state.detail).toContain('[redacted]');
  });

  it('rotates expiring credentials and persists the replacement token', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.store.set(TOKEN_KEY, storedToken({ expiresAt: Date.now() - 1000 }));
    mocks.refreshAsync.mockResolvedValue({
      accessToken: 'rotated-access',
      refreshToken: 'rotated-refresh',
      expiresIn: 43_200,
      scope: 'channels:read',
      rawResponse: { ok: true, expires_in: 43_200 },
    });

    const state = await getSlackConnectionState(1, false);

    expect(state.status).toBe('connected');
    expect(mocks.store.get(TOKEN_KEY)).toContain('rotated-access');
    expect(mocks.store.get(TOKEN_KEY)).not.toContain('refresh-token');
  });

  it('uses the stored Slack token for real API calls', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.store.set(TOKEN_KEY, storedToken());

    const data = await slackApiJson<{ channels: { name: string }[] }>(
      1,
      'https://slack.com/api/conversations.list?types=public_channel'
    );

    expect(data.channels[0].name).toBe('general');
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('conversations.list'),
      expect.objectContaining({ headers: expect.any(Headers) })
    );
    const [, init] = vi.mocked(fetch).mock.calls[0];
    expect((init?.headers as Headers).get('Authorization')).toBe('Bearer access-token');
  });

  it('revokes and removes the stored token on disconnect', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.store.set(TOKEN_KEY, storedToken());

    const result = await disconnectSlack(1);

    expect(result.revoked).toBe(true);
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('does not claim revocation when Slack omits the revoked flag', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.store.set(TOKEN_KEY, storedToken());
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ ok: true }));

    const result = await disconnectSlack(1);

    expect(result.revoked).toBe(false);
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('tries the access token after refresh-token revocation fails', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.store.set(TOKEN_KEY, storedToken());
    let revokeCalls = 0;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (String(input).includes('auth.revoke')) {
        revokeCalls += 1;
        return String(init?.body ?? '').includes('refresh-token')
          ? jsonResponse({ ok: false, error: 'invalid_auth' })
          : jsonResponse({ ok: true, revoked: true });
      }

      return jsonResponse({ ok: true });
    });

    const result = await disconnectSlack(1);

    expect(revokeCalls).toBe(2);
    expect(result.revoked).toBe(true);
    expect(result.detail).toContain('invalid_auth');
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });

  it('treats a cancelled OAuth prompt as an explicit cancellation', async () => {
    process.env.EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID = '123.456';
    mocks.promptAsync.mockResolvedValue({ type: 'cancel' });

    await expect(connectSlack(1)).rejects.toMatchObject({ kind: 'cancelled' });
    expect(mocks.store.has(TOKEN_KEY)).toBe(false);
  });
});
