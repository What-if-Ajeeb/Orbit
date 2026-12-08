import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

import {
  API_TIMEOUT_MS,
  AUTH_TIMEOUT_MS,
  OAUTH_PROVIDER_REDIRECT_URI,
  REFRESH_MARGIN_MS,
  SingleFlight,
  defaultRetryable,
  getConnectionEnv,
  grantedScopes,
  makeTimeoutSignal,
  missingScopes,
  promptWithAppRedirect,
  retryAfterMs,
  sanitizeSlackMessage,
  validateRedirectUri,
  withBodyTimeout,
  withRetry,
} from '@/platform/connections/shared';
import {
  ConnectionError,
  type ConnectionErrorKind,
  type ConnectionState,
  type ConnectionStatus,
} from '@/platform/connections/types';

const AUTHORIZATION_ENDPOINT = 'https://slack.com/oauth/v2/authorize';
const TOKEN_ENDPOINT = 'https://slack.com/api/oauth.v2.user.access';
const VERIFY_URL = 'https://slack.com/api/auth.test';
const REVOKE_URL = 'https://slack.com/api/auth.revoke';

/** Read-only public channel metadata. No history scopes are requested. */
export const SLACK_USER_SCOPES = ['channels:read'] as const;

const SLACK_LABEL = 'Slack';
const SLACK_DESCRIPTION = 'List public channels from your Slack workspace.';

export type SlackConfig = {
  clientId: string;
  redirectUri: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
};

type StoredSlackToken = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scope: string;
  email: string | null;
  teamId: string | null;
  lastError: string | null;
  updatedAt: number;
};

type TokenLike = {
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresIn?: number | null;
  scope?: string | null;
  email?: string | null;
  teamId?: string | null;
  ok?: boolean;
  error?: unknown;
};

type JsonRecord = Record<string, unknown>;

let cachedConfig: SlackConfig | null = null;
let cachedConfigClientId: string | null = null;
const refreshFlights = new SingleFlight();

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function getSlackConfig(): SlackConfig | null {
  const clientId = getConnectionEnv('EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID');

  if (!clientId) {
    cachedConfig = null;
    cachedConfigClientId = null;
    return null;
  }

  if (cachedConfig && cachedConfigClientId === clientId) {
    return cachedConfig;
  }

  const configuredRedirect = getConnectionEnv('EXPO_PUBLIC_SLACK_REDIRECT_URI');
  const redirectUri = validateRedirectUri(configuredRedirect || OAUTH_PROVIDER_REDIRECT_URI);

  cachedConfig = {
    clientId,
    redirectUri,
    authorizationEndpoint: AUTHORIZATION_ENDPOINT,
    tokenEndpoint: TOKEN_ENDPOINT,
  };
  cachedConfigClientId = clientId;
  return cachedConfig;
}

export function isSlackConnectionConfigured(): boolean {
  return getSlackConfig() !== null;
}

export function slackConnectionLabel(): string {
  return SLACK_LABEL;
}

export function slackConnectionScopes(): string[] {
  return [...SLACK_USER_SCOPES];
}

function storageKey(userId: number): string {
  return `orbit.connection.slack.${userId}.v1`;
}

async function readStoredToken(userId: number): Promise<StoredSlackToken | null> {
  const raw = await SecureStore.getItemAsync(storageKey(userId));

  if (!raw) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(raw);

    if (!isRecord(value) || typeof value.accessToken !== 'string' || !value.accessToken) {
      return null;
    }

    return {
      accessToken: value.accessToken,
      refreshToken:
        typeof value.refreshToken === 'string' && value.refreshToken
          ? value.refreshToken
          : null,
      expiresAt:
        typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt)
          ? value.expiresAt
          : 0,
      scope: typeof value.scope === 'string' ? value.scope : '',
      email: typeof value.email === 'string' ? value.email : null,
      teamId: typeof value.teamId === 'string' ? value.teamId : null,
      lastError: typeof value.lastError === 'string' ? value.lastError : null,
      updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

async function writeStoredToken(userId: number, token: StoredSlackToken): Promise<void> {
  await SecureStore.setItemAsync(storageKey(userId), JSON.stringify(token), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

async function deleteStoredToken(userId: number): Promise<void> {
  await SecureStore.deleteItemAsync(storageKey(userId));
}

async function patchStoredToken(
  userId: number,
  patch: Partial<StoredSlackToken>
): Promise<void> {
  const current = await readStoredToken(userId);

  if (!current) {
    return;
  }

  await writeStoredToken(userId, { ...current, ...patch });
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  return null;
}

function firstNumber(...values: unknown[]): number | null {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
  }

  return null;
}

/** Slack wraps user tokens in `authed_user` on some responses. */
function tokenLikeFromResponse(value: unknown): TokenLike {
  if (!isRecord(value)) {
    return {};
  }

  const authed = isRecord(value.authed_user) ? value.authed_user : {};
  const authedId = firstString(authed.id);

  return {
    accessToken: firstString(value.access_token, authed.access_token) ?? undefined,
    refreshToken: firstString(value.refresh_token, authed.refresh_token) ?? undefined,
    expiresIn: firstNumber(value.expires_in, authed.expires_in) ?? undefined,
    scope: firstString(value.scope, authed.scope) ?? undefined,
    email: firstString(authed.email) ?? (authedId ? `Slack user ${authedId}` : undefined),
    teamId: firstString(
      isRecord(value.team) ? value.team.id : null,
      value.team_id,
      authed.team_id
    ) ?? undefined,
    ok: typeof value.ok === 'boolean' ? value.ok : undefined,
    error: value.error,
  };
}

function tokenLikeFromAuthSession(response: {
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresIn?: number | null;
  scope?: string | null;
  rawResponse?: unknown;
}): TokenLike {
  const raw = tokenLikeFromResponse(response.rawResponse);

  return {
    accessToken: response.accessToken || raw.accessToken,
    refreshToken: response.refreshToken || raw.refreshToken,
    expiresIn: typeof response.expiresIn === 'number' ? response.expiresIn : raw.expiresIn,
    scope: response.scope || raw.scope,
    email: raw.email,
    teamId: raw.teamId,
    ok: raw.ok,
    error: raw.error,
  };
}

function errorCode(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (isRecord(value) && typeof value.error === 'string') {
    return value.error;
  }

  return '';
}

function assertSlackSuccess(token: TokenLike): void {
  if (token.ok === false) {
    const code = errorCode(token.error) || 'unknown_error';
    throw new ConnectionError(
      'unauthorized',
      `Slack sign-in failed. ${sanitizeSlackMessage(code)}`,
      'slack'
    );
  }
}

function toStoredToken(token: TokenLike, previous: StoredSlackToken | null): StoredSlackToken {
  assertSlackSuccess(token);
  const accessToken = token.accessToken?.trim();

  if (!accessToken) {
    throw new ConnectionError('api', 'Slack did not return an access token.', 'slack');
  }

  const confirmed = grantedScopes(token.scope, [...SLACK_USER_SCOPES]);

  return {
    accessToken,
    refreshToken: token.refreshToken?.trim() || previous?.refreshToken || null,
    expiresAt:
      typeof token.expiresIn === 'number' && Number.isFinite(token.expiresIn) && token.expiresIn > 0
        ? Date.now() + token.expiresIn * 1000
        : 0,
    scope: confirmed.length > 0 ? confirmed.join(',') : '',
    email: token.email || previous?.email || null,
    teamId: token.teamId || previous?.teamId || null,
    lastError: null,
    updatedAt: Date.now(),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  externalSignal?: AbortSignal | null
): Promise<Response> {
  const timeout = makeTimeoutSignal(API_TIMEOUT_MS, externalSignal);

  try {
    return await fetch(url, { ...init, signal: timeout.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ConnectionError('network', 'Slack did not respond in time. Try again.', 'slack');
    }

    throw new ConnectionError('network', 'Could not reach Slack. Check your connection.', 'slack');
  } finally {
    timeout.cancel();
  }
}

function statusForSlackError(code: string, detail?: string, status = 0): ConnectionError {
  const cleanDetail = sanitizeSlackMessage(detail || code);
  const suffix = cleanDetail ? ` ${cleanDetail}` : '';
  const normalizedCode = code.trim().split(/\s+/)[0] || '';

  if (['invalid_auth', 'token_expired', 'token_revoked', 'account_inactive'].includes(normalizedCode)) {
    return new ConnectionError(
      'expired',
      `Slack sign-in expired. Reconnect to continue.${suffix}`,
      'slack'
    );
  }

  if (['missing_scope', 'forbidden', 'not_allowed_token_type'].includes(normalizedCode)) {
    return new ConnectionError(
      'forbidden',
      `Slack denied access. Check the app's user scopes.${suffix}`,
      'slack'
    );
  }

  if (normalizedCode === 'ratelimited' || status === 429 || status >= 500) {
    return new ConnectionError(
      'rate_limited',
      `Slack is temporarily unavailable. Try again shortly.${suffix}`,
      'slack'
    );
  }

  return new ConnectionError(
    'api',
    sanitizeSlackMessage(detail || `Slack returned ${code || 'an error'}.`),
    'slack'
  );
}

async function fetchSlackJson(
  token: StoredSlackToken,
  url: string,
  init: RequestInit = {},
  externalSignal?: AbortSignal | null
): Promise<JsonRecord> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token.accessToken}`);

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/x-www-form-urlencoded');
  }

  const response = await fetchWithTimeout(url, { ...init, headers }, externalSignal);
  let data: unknown;

  try {
    data = await withBodyTimeout(
      response.json(),
      'Slack did not respond in time. Try again.'
    );
  } catch {
    throw new ConnectionError('api', 'Slack returned an invalid response.', 'slack');
  }

  if (!isRecord(data)) {
    throw new ConnectionError('api', 'Slack returned an invalid response.', 'slack');
  }

  if (data.ok === false) {
    const retryAfter = retryAfterMs(response.headers?.get?.('Retry-After') ?? null);
    throw statusForSlackError(errorCode(data.error), undefined, retryAfter ? 429 : 0);
  }

  if (!response.ok) {
    throw statusForSlackError(`http_${response.status}`, undefined, response.status);
  }

  return data;
}

async function verifyToken(
  token: StoredSlackToken,
  signal?: AbortSignal | null
): Promise<void> {
  await fetchSlackJson(token, VERIFY_URL, { method: 'POST', body: '' }, signal);
}

function needsRefresh(token: StoredSlackToken): boolean {
  return token.expiresAt > 0 && token.expiresAt <= Date.now() + REFRESH_MARGIN_MS;
}

function refreshKind(error: unknown): ConnectionErrorKind {
  if (error instanceof ConnectionError && error.kind === 'rate_limited') {
    return 'rate_limited';
  }

  if (error instanceof ConnectionError && error.kind === 'network') {
    return 'network';
  }

  return 'expired';
}

async function performRefresh(
  userId: number,
  token: StoredSlackToken,
  config: SlackConfig
): Promise<StoredSlackToken> {
  if (!token.refreshToken) {
    throw new ConnectionError('expired', 'Slack sign-in expired. Reconnect to continue.', 'slack');
  }

  try {
    const refreshed = await withBodyTimeout(
      AuthSession.refreshAsync(
        { clientId: config.clientId, refreshToken: token.refreshToken },
        { tokenEndpoint: config.tokenEndpoint }
      ),
      'Slack token refresh timed out. Try again.',
      AUTH_TIMEOUT_MS
    );

    const next = toStoredToken(tokenLikeFromAuthSession(refreshed), token);

    if (!next.refreshToken) {
      throw new ConnectionError(
        'reauthorization_required',
        'Slack needs you to sign in again to keep this connection active.',
        'slack'
      );
    }

    await writeStoredToken(userId, next);
    return next;
  } catch (error) {
    if (error instanceof ConnectionError) {
      throw error;
    }

    const detail = sanitizeSlackMessage(error instanceof Error ? error.message : 'Unknown error');

    if (/invalid_grant|invalid_client|unauthorized_client|token_revoked/i.test(detail)) {
      throw new ConnectionError(
        'expired',
        `Slack sign-in expired. Reconnect to continue. ${detail}`,
        'slack'
      );
    }

    throw new ConnectionError(
      refreshKind(error),
      `Slack token refresh failed. Try again. ${detail}`,
      'slack'
    );
  }
}

async function refreshToken(
  userId: number,
  token: StoredSlackToken,
  config: SlackConfig
): Promise<StoredSlackToken> {
  return refreshFlights.run(`${userId}:slack`, async () => {
    const latest = (await readStoredToken(userId)) ?? token;

    if (!needsRefresh(latest)) {
      return latest;
    }

    return performRefresh(userId, latest, config);
  });
}

async function resolveToken(
  userId: number,
  signal?: AbortSignal | null
): Promise<StoredSlackToken | null> {
  const token = await readStoredToken(userId);

  if (!token) {
    return null;
  }

  const config = getSlackConfig();

  if (!config) {
    throw new ConnectionError('not_configured', 'Slack OAuth is not configured in this build.', 'slack');
  }

  if (needsRefresh(token)) {
    return refreshToken(userId, token, config);
  }

  if (signal?.aborted) {
    throw new ConnectionError('network', 'Request cancelled.', 'slack');
  }

  return token;
}

/** Internal only: callers use slackApiJson so the token never leaves this module. */
async function getAuthorizedToken(
  userId: number,
  signal?: AbortSignal | null
): Promise<StoredSlackToken> {
  const token = await resolveToken(userId, signal);

  if (!token) {
    throw new ConnectionError('unauthorized', 'Slack is not connected.', 'slack');
  }

  return token;
}

export async function slackApiJson<T>(
  userId: number,
  url: string,
  init: RequestInit = {},
  signal?: AbortSignal | null
): Promise<T> {
  const token = await getAuthorizedToken(userId, signal);

  if (signal?.aborted) {
    throw new ConnectionError('network', 'Request cancelled.', 'slack');
  }

  const task = () => fetchSlackJson(token, url, init, signal);
  const idempotent = !init.method || init.method.toUpperCase() === 'GET';

  const data = idempotent
    ? await withRetry(task, {
        retries: 1,
        baseDelayMs: 350,
        maxDelayMs: 1_500,
        shouldRetry: defaultRetryable,
        signal,
      })
    : await task();

  return data as T;
}

function validatedCode(
  request: AuthSession.AuthRequest,
  result: AuthSession.AuthSessionResult
): { code: string; codeVerifier: string } {
  if (result.type === 'cancel' || result.type === 'dismiss') {
    throw new ConnectionError('cancelled', 'Slack sign-in was cancelled.', 'slack');
  }

  if (result.type === 'locked') {
    throw new ConnectionError(
      'network',
      'Another sign-in is already in progress. Try again in a moment.',
      'slack'
    );
  }

  if (result.type !== 'success') {
    const detail =
      result.type === 'error' && typeof result.error?.message === 'string'
        ? sanitizeSlackMessage(result.error.message)
        : 'Slack sign-in failed.';
    throw new ConnectionError('unauthorized', detail, 'slack');
  }

  if (!request.state || result.params.state !== request.state) {
    throw new ConnectionError('unauthorized', 'Slack sign-in state did not match. Try again.', 'slack');
  }

  const codeVerifier = request.codeVerifier;

  if (!codeVerifier) {
    throw new ConnectionError('unauthorized', 'Slack sign-in could not be secured. Try again.', 'slack');
  }

  const code = result.params.code;

  if (!code) {
    throw new ConnectionError('unauthorized', 'Slack did not return an authorization code.', 'slack');
  }

  return { code, codeVerifier };
}

export async function connectSlack(userId: number): Promise<ConnectionState> {
  const config = getSlackConfig();

  if (!config) {
    throw new ConnectionError(
      'not_configured',
      'Add EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID (and optional redirect URI) before connecting.',
      'slack'
    );
  }

  const request = new AuthSession.AuthRequest({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scopes: [],
    responseType: AuthSession.ResponseType.Code,
    usePKCE: true,
    // Slack uses `user_scope` for user tokens. Custom-scheme clients must use PKCE.
    extraParams: { user_scope: SLACK_USER_SCOPES.join(',') },
  });

  const result = await withBodyTimeout(
    promptWithAppRedirect(
      request,
      { authorizationEndpoint: config.authorizationEndpoint },
      AuthSession.makeRedirectUri({ scheme: 'orbit', path: 'oauthredirect' })
    ),
    'Slack sign-in timed out. Try again.',
    AUTH_TIMEOUT_MS
  );

  const { code, codeVerifier } = validatedCode(request, result);

  let exchanged: Awaited<ReturnType<typeof AuthSession.exchangeCodeAsync>>;

  try {
    exchanged = await withBodyTimeout(
      AuthSession.exchangeCodeAsync(
        {
          clientId: config.clientId,
          code,
          redirectUri: config.redirectUri,
          extraParams: { code_verifier: codeVerifier },
        },
        { tokenEndpoint: config.tokenEndpoint }
      ),
      'Slack sign-in timed out. Try again.',
      AUTH_TIMEOUT_MS
    );
  } catch (error) {
    if (error instanceof ConnectionError) {
      throw error;
    }

    const detail = sanitizeSlackMessage(error instanceof Error ? error.message : 'Unknown error');
    throw new ConnectionError('unauthorized', `Slack sign-in failed. ${detail}`, 'slack');
  }

  const stored = toStoredToken(tokenLikeFromAuthSession(exchanged), null);
  await writeStoredToken(userId, stored);

  try {
    await verifyToken(stored);
  } catch (error) {
    await deleteStoredToken(userId);
    throw error;
  }

  return getSlackConnectionState(userId, false);
}

async function revokeOne(token: StoredSlackToken, value: string): Promise<boolean> {
  const response = await fetchSlackJson(token, REVOKE_URL, {
    method: 'POST',
    body: `token=${encodeURIComponent(value)}`,
  });

  // Slack returns `ok: true` even when nothing was revoked. Trust only the
  // explicit `revoked` boolean so the UI never claims a revocation that failed.
  return response.revoked === true;
}

export async function disconnectSlack(
  userId: number
): Promise<{ revoked: boolean; detail: string | null }> {
  const token = await readStoredToken(userId);
  const config = getSlackConfig();
  const values = Array.from(
    new Set([token?.refreshToken, token?.accessToken].filter(
      (value): value is string => typeof value === 'string' && Boolean(value)
    ))
  );
  let revoked = false;
  let detail: string | null = null;

  if (config && token) {
    for (const value of values) {
      try {
        if (await revokeOne(token, value)) {
          revoked = true;
        }
      } catch (error) {
        const failure = sanitizeSlackMessage(
          error instanceof Error ? error.message : 'Slack revocation failed.'
        );
        detail = detail ? `${detail}; ${failure}` : failure;
      }
    }
  }

  await deleteStoredToken(userId);

  return {
    revoked,
    detail: detail ? `Removed on this device. Provider revocation failed: ${detail}` : null,
  };
}

/** Lightweight, offline workspace identity for approval binding; never returns a token. */
export async function getSlackConnectionIdentity(userId: number): Promise<string | null> {
  const token = await readStoredToken(userId);
  return token?.teamId || token?.email || null;
}

export async function clearSlackConnections(userId: number): Promise<void> {
  await deleteStoredToken(userId);
}

function statusForSlackState(error: unknown): { status: ConnectionStatus; detail: string } {
  if (error instanceof ConnectionError) {
    switch (error.kind) {
      case 'expired':
      case 'reauthorization_required':
        return { status: error.kind, detail: error.message };
      case 'rate_limited':
        return { status: 'rate_limited', detail: error.message };
      case 'network':
        return { status: 'offline', detail: error.message };
      case 'not_configured':
        return { status: 'not_configured', detail: error.message };
      default:
        return { status: 'error', detail: error.message };
    }
  }

  return {
    status: 'error',
    detail: sanitizeSlackMessage(error instanceof Error ? error.message : 'Unknown error'),
  };
}

function baseState(config: SlackConfig | null) {
  return {
    id: 'slack' as const,
    provider: 'slack' as const,
    label: SLACK_LABEL,
    description: SLACK_DESCRIPTION,
    configured: Boolean(config),
    expiresAt: null,
    lastCheckedAt: null,
    email: null,
    accountId: null,
    scopes: [] as string[],
    requiredScopes: slackConnectionScopes(),
    detail: null,
    unverified: false,
  };
}

export async function getSlackConnectionState(
  userId: number,
  verify = true,
  signal?: AbortSignal | null
): Promise<ConnectionState> {
  const config = getSlackConfig();
  const base = baseState(config);

  if (!config) {
    return {
      ...base,
      status: 'not_configured',
      detail: 'Set EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID to enable this integration.',
    };
  }

  try {
    const token = await resolveToken(userId, signal);

    if (!token) {
      return { ...base, status: 'disconnected' };
    }

    const scopes = token.scope ? grantedScopes(token.scope, base.requiredScopes) : [];
    const missing = missingScopes(scopes, base.requiredScopes);

    const state: ConnectionState = {
      ...base,
      status:
        missing.length > 0 && token.refreshToken === null
          ? 'reauthorization_required'
          : missing.length > 0
            ? 'error'
            : 'connected',
      scopes,
      expiresAt: token.expiresAt || null,
      lastCheckedAt: Date.now(),
      email: token.email,
      accountId: token.teamId,
      detail:
        missing.length > 0
          ? `The connected Slack workspace is missing: ${missing.join(', ')}. Reconnect to grant it.`
          : token.lastError,
      unverified: !verify,
    };

    if (verify) {
      try {
        await verifyToken(token, signal);
      } catch (error) {
        await patchStoredToken(userId, {
          lastError: sanitizeSlackMessage(
            error instanceof Error ? error.message : 'Connection check failed.'
          ),
        });

        const mapped = statusForSlackState(error);
        return {
          ...state,
          status: mapped.status,
          detail: mapped.detail,
          unverified: false,
        };
      }
    }

    return state;
  } catch (error) {
    const mapped = statusForSlackState(error);
    return { ...base, status: mapped.status, detail: mapped.detail };
  }
}

export async function listSlackConnectionStates(
  userId: number,
  verify = true,
  signal?: AbortSignal | null
): Promise<ConnectionState[]> {
  return [await getSlackConnectionState(userId, verify, signal)];
}

/** Used by tool metadata (not by plugin JavaScript). */
export function requiredSlackScopesForTool(): string[] {
  return [...SLACK_USER_SCOPES];
}
