import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

import {
  API_TIMEOUT_MS,
  AUTH_TIMEOUT_MS,
  OAUTH_PROVIDER_REDIRECT_URI,
  REFRESH_MARGIN_MS,
  SingleFlight,
  decodeJwtPayload,
  defaultRetryable,
  getConnectionEnv,
  grantedScopes,
  makeTimeoutSignal,
  missingScopes,
  promptWithAppRedirect,
  retryAfterMs,
  sanitizeConnectionMessage,
  validateRedirectUri,
  withBodyTimeout,
  withRetry,
} from '@/platform/connections/shared';
import {
  ConnectionError,
  type ConnectionState,
  type ConnectionStatus,
  type GoogleConnectionId,
  type ConnectionErrorKind,
} from '@/platform/connections/types';

export { redactConnectionText, sanitizeConnectionMessage } from '@/platform/connections/shared';

const AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const REVOCATION_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

const CONNECTION_META: Record<
  GoogleConnectionId,
  { label: string; description: string; scopes: string[]; verifyUrl: string }
> = {
  gmail: {
    label: 'Gmail',
    description: 'Search, read, draft and send mail with approval.',
    scopes: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.compose',
      'https://www.googleapis.com/auth/gmail.send',
    ],
    verifyUrl: 'https://gmail.googleapis.com/gmail/v1/users/me/profile',
  },
  google_drive: {
    label: 'Google Drive',
    description: 'Search and read permitted files; manage files with approval.',
    scopes: [
      'https://www.googleapis.com/auth/drive.readonly',
      'https://www.googleapis.com/auth/drive.file',
    ],
    verifyUrl: 'https://www.googleapis.com/drive/v3/about?fields=user',
  },
};

export type GoogleConfig = {
  clientId: string;
  redirectUri: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  revocationEndpoint: string;
};

type StoredGoogleToken = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scope: string;
  tokenType: string;
  email: string | null;
  lastError: string | null;
  updatedAt: number;
};

type TokenLike = {
  accessToken?: string | null;
  refreshToken?: string | null;
  expiresIn?: number | null;
  scope?: string | null;
  tokenType?: string | null;
  idToken?: string | null;
};

let cachedConfig: GoogleConfig | null = null;
let cachedConfigClientId: string | null = null;
const refreshFlights = new SingleFlight();

export function getGoogleConfig(): GoogleConfig | null {
  const clientId =
    getConnectionEnv('EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID') ||
    getConnectionEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID');

  if (!clientId) {
    cachedConfig = null;
    cachedConfigClientId = null;
    return null;
  }

  if (cachedConfig && cachedConfigClientId === clientId) {
    return cachedConfig;
  }

  const configuredRedirect = getConnectionEnv('EXPO_PUBLIC_GOOGLE_REDIRECT_URI');
  const redirectUri = validateRedirectUri(configuredRedirect || OAUTH_PROVIDER_REDIRECT_URI);

  cachedConfig = {
    clientId,
    redirectUri,
    authorizationEndpoint: AUTHORIZATION_ENDPOINT,
    tokenEndpoint: TOKEN_ENDPOINT,
    revocationEndpoint: REVOCATION_ENDPOINT,
  };
  cachedConfigClientId = clientId;
  return cachedConfig;
}

export function isGoogleConnectionConfigured(): boolean {
  return getGoogleConfig() !== null;
}

export function connectionLabel(id: GoogleConnectionId): string {
  return CONNECTION_META[id].label;
}

export function connectionScopes(id: GoogleConnectionId): string[] {
  return [...CONNECTION_META[id].scopes];
}

function storageKey(userId: number, id: GoogleConnectionId): string {
  return `orbit.connection.google.${userId}.${id}.v1`;
}

async function readStoredToken(
  userId: number,
  id: GoogleConnectionId
): Promise<StoredGoogleToken | null> {
  const raw = await SecureStore.getItemAsync(storageKey(userId, id));

  return parseStoredToken(raw);
}

function parseStoredToken(raw: string | null): StoredGoogleToken | null {
  if (!raw) {
    return null;
  }

  try {
    const value: unknown = JSON.parse(raw);

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }

    const record = value as Record<string, unknown>;

    if (typeof record.accessToken !== 'string' || !record.accessToken) {
      return null;
    }

    return {
      accessToken: record.accessToken,
      refreshToken:
        typeof record.refreshToken === 'string' && record.refreshToken
          ? record.refreshToken
          : null,
      expiresAt:
        typeof record.expiresAt === 'number' && Number.isFinite(record.expiresAt)
          ? record.expiresAt
          : 0,
      scope: typeof record.scope === 'string' ? record.scope : '',
      tokenType: record.tokenType === 'Bearer' ? record.tokenType : 'Bearer',
      email: typeof record.email === 'string' ? record.email : null,
      lastError: typeof record.lastError === 'string' ? record.lastError : null,
      updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0,
    };
  } catch {
    return null;
  }
}

async function writeStoredToken(
  userId: number,
  id: GoogleConnectionId,
  token: StoredGoogleToken
): Promise<void> {
  await SecureStore.setItemAsync(storageKey(userId, id), JSON.stringify(token), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

async function deleteStoredToken(userId: number, id: GoogleConnectionId): Promise<void> {
  await SecureStore.deleteItemAsync(storageKey(userId, id));
}

async function patchStoredToken(
  userId: number,
  id: GoogleConnectionId,
  patch: Partial<StoredGoogleToken>
): Promise<void> {
  const current = await readStoredToken(userId, id);

  if (!current) {
    return;
  }

  await writeStoredToken(userId, id, { ...current, ...patch });
}

function emailFromIdToken(idToken: string | null | undefined): string | null {
  const payload = decodeJwtPayload(idToken);
  return typeof payload?.email === 'string' && payload.email.trim() ? payload.email.trim() : null;
}

function toStoredToken(
  id: GoogleConnectionId,
  token: TokenLike,
  previous: StoredGoogleToken | null
): StoredGoogleToken {
  const accessToken = token.accessToken?.trim();

  if (!accessToken) {
    throw new ConnectionError('api', 'Google did not return an access token.', id);
  }

  const requested = connectionScopes(id);
  const confirmed = grantedScopes(token.scope, requested);

  return {
    accessToken,
    refreshToken: token.refreshToken?.trim() || previous?.refreshToken || null,
    expiresAt:
      typeof token.expiresIn === 'number' && Number.isFinite(token.expiresIn) && token.expiresIn > 0
        ? Date.now() + token.expiresIn * 1000
        : 0,
    scope: confirmed.length > 0 ? confirmed.join(' ') : '',
    tokenType: 'Bearer',
    email: emailFromIdToken(token.idToken) || previous?.email || null,
    lastError: null,
    updatedAt: Date.now(),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  provider: string,
  externalSignal?: AbortSignal | null
): Promise<Response> {
  const timeout = makeTimeoutSignal(API_TIMEOUT_MS, externalSignal);

  try {
    return await fetch(url, { ...init, signal: timeout.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ConnectionError('network', `${provider} did not respond in time. Try again.`);
    }

    throw new ConnectionError('network', `Could not reach ${provider}. Check your connection.`);
  } finally {
    timeout.cancel();
  }
}

async function readErrorDetail(response: Response): Promise<string> {
  const raw = await withBodyTimeout(
    response.text(),
    'Google did not respond in time. Try again.'
  );

  try {
    const parsed: unknown = JSON.parse(raw);
    const record = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    const error = record.error && typeof record.error === 'object' ? (record.error as Record<string, unknown>) : record;
    const message =
      typeof error.message === 'string'
        ? error.message
        : typeof error.error_description === 'string'
          ? error.error_description
          : raw;

    return sanitizeConnectionMessage(message || `Google returned HTTP ${response.status}.`);
  } catch {
    return sanitizeConnectionMessage(`Google returned HTTP ${response.status}.`);
  }
}

function statusFromResponse(response: Response, detail: string, retryAfter: number): ConnectionError {
  if (response.status === 401) {
    return new ConnectionError('expired', `Google sign-in expired. Reconnect to continue. ${detail}`);
  }

  if (response.status === 403) {
    return new ConnectionError(
      'forbidden',
      `Google denied access. Check the enabled API and granted scopes. ${detail}`
    );
  }

  if (response.status === 429 || response.status >= 500) {
    return new ConnectionError(
      'rate_limited',
      `Google is temporarily unavailable${retryAfter > 0 ? ` (retry in ${Math.ceil(retryAfter / 1000)}s)` : ''}. ${detail}`
    );
  }

  return new ConnectionError('api', detail);
}

async function apiFetchWithToken(
  id: GoogleConnectionId,
  token: StoredGoogleToken,
  url: string,
  init: RequestInit = {},
  externalSignal?: AbortSignal | null
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `${token.tokenType || 'Bearer'} ${token.accessToken}`);

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetchWithTimeout(url, { ...init, headers }, 'Google', externalSignal);

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    const retryAfter = retryAfterMs(response.headers?.get?.('Retry-After') ?? null);
    throw statusFromResponse(response, detail, retryAfter ?? 0);
  }

  return response;
}

async function verifyToken(
  id: GoogleConnectionId,
  token: StoredGoogleToken,
  signal?: AbortSignal | null
): Promise<void> {
  await apiFetchWithToken(id, token, CONNECTION_META[id].verifyUrl, {}, signal);
}

function needsRefresh(token: StoredGoogleToken): boolean {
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
  id: GoogleConnectionId,
  token: StoredGoogleToken,
  config: GoogleConfig
): Promise<StoredGoogleToken> {
  if (!token.refreshToken) {
    throw new ConnectionError('expired', 'Google sign-in expired. Reconnect to continue.', id);
  }

  try {
    const refreshed = await withBodyTimeout(
      AuthSession.refreshAsync(
        { clientId: config.clientId, refreshToken: token.refreshToken },
        { tokenEndpoint: config.tokenEndpoint }
      ),
      'Google token refresh timed out. Try again.',
      AUTH_TIMEOUT_MS
    );

    const next = toStoredToken(id, refreshed, token);

    if (!next.refreshToken) {
      throw new ConnectionError(
        'reauthorization_required',
        'Google needs you to sign in again to keep this connection active.',
        id
      );
    }

    await writeStoredToken(userId, id, next);
    return next;
  } catch (error) {
    if (error instanceof ConnectionError) {
      throw error;
    }

    const detail = sanitizeConnectionMessage(error instanceof Error ? error.message : 'Unknown error');

    if (/invalid_grant|invalid_client|unauthorized_client/i.test(detail)) {
      throw new ConnectionError(
        'expired',
        `Google sign-in expired. Reconnect to continue. ${detail}`,
        id
      );
    }

    throw new ConnectionError(
      refreshKind(error),
      `Google token refresh failed. Try again. ${detail}`,
      id
    );
  }
}

async function refreshToken(
  userId: number,
  id: GoogleConnectionId,
  token: StoredGoogleToken,
  config: GoogleConfig
): Promise<StoredGoogleToken> {
  return refreshFlights.run(`${userId}:${id}`, async () => {
    const latest = (await readStoredToken(userId, id)) ?? token;

    if (!needsRefresh(latest)) {
      return latest;
    }

    return performRefresh(userId, id, latest, config);
  });
}

async function resolveToken(
  userId: number,
  id: GoogleConnectionId,
  signal?: AbortSignal | null
): Promise<StoredGoogleToken | null> {
  const token = await readStoredToken(userId, id);

  if (!token) {
    return null;
  }

  const config = getGoogleConfig();

  if (!config) {
    throw new ConnectionError('not_configured', 'Google OAuth is not configured in this build.', id);
  }

  if (needsRefresh(token)) {
    return refreshToken(userId, id, token, config);
  }

  if (signal?.aborted) {
    throw new ConnectionError('network', 'Request cancelled.', id);
  }

  return token;
}

/** Internal only: callers use googleApiFetch so the token never leaves this module. */
async function getAuthorizedToken(
  userId: number,
  id: GoogleConnectionId,
  signal?: AbortSignal | null
): Promise<StoredGoogleToken> {
  const token = await resolveToken(userId, id, signal);

  if (!token) {
    throw new ConnectionError('unauthorized', `${connectionLabel(id)} is not connected.`, id);
  }

  return token;
}

export async function googleApiFetch(
  userId: number,
  id: GoogleConnectionId,
  url: string,
  init: RequestInit = {},
  signal?: AbortSignal | null
): Promise<Response> {
  const token = await getAuthorizedToken(userId, id, signal);

  if (signal?.aborted) {
    throw new ConnectionError('network', 'Request cancelled.', id);
  }

  const task = () => apiFetchWithToken(id, token, url, init, signal);
  const idempotent = !init.method || init.method.toUpperCase() === 'GET';

  return idempotent
    ? withRetry(task, {
        retries: 1,
        baseDelayMs: 350,
        maxDelayMs: 1_500,
        shouldRetry: defaultRetryable,
        signal,
      })
    : task();
}

export async function googleApiJson<T>(
  userId: number,
  id: GoogleConnectionId,
  url: string,
  init: RequestInit = {},
  signal?: AbortSignal | null
): Promise<T> {
  const response = await googleApiFetch(userId, id, url, init, signal);
  const data = await withBodyTimeout(
    response.json(),
    'Google did not respond in time. Try again.'
  );

  if (data === null || typeof data !== 'object') {
    throw new ConnectionError('api', 'Google returned an invalid response.', id);
  }

  return data as T;
}

function validatedCode(
  request: AuthSession.AuthRequest,
  result: AuthSession.AuthSessionResult,
  id: GoogleConnectionId
): { code: string; codeVerifier: string } {
  if (result.type === 'cancel' || result.type === 'dismiss') {
    throw new ConnectionError('cancelled', 'Google sign-in was cancelled.', id);
  }

  if (result.type === 'locked') {
    throw new ConnectionError(
      'network',
      'Another sign-in is already in progress. Try again in a moment.',
      id
    );
  }

  if (result.type !== 'success') {
    const detail =
      result.type === 'error' && typeof result.error?.message === 'string'
        ? sanitizeConnectionMessage(result.error.message)
        : 'Google sign-in failed.';
    throw new ConnectionError('unauthorized', detail, id);
  }

  if (!request.state || result.params.state !== request.state) {
    throw new ConnectionError('unauthorized', 'Google sign-in state did not match. Try again.', id);
  }

  const codeVerifier = request.codeVerifier;

  if (!codeVerifier) {
    throw new ConnectionError('unauthorized', 'Google sign-in could not be secured. Try again.', id);
  }

  const code = result.params.code;

  if (!code) {
    throw new ConnectionError('unauthorized', 'Google did not return an authorization code.', id);
  }

  return { code, codeVerifier };
}

export async function connectGoogle(userId: number, id: GoogleConnectionId): Promise<ConnectionState> {
  const config = getGoogleConfig();

  if (!config) {
    throw new ConnectionError(
      'not_configured',
      'Add EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID (and optional redirect URI) before connecting.',
      id
    );
  }

  const request = new AuthSession.AuthRequest({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scopes: CONNECTION_META[id].scopes,
    responseType: AuthSession.ResponseType.Code,
    usePKCE: true,
    extraParams: { access_type: 'offline', prompt: 'consent' },
  });

  const result = await withBodyTimeout(
    promptWithAppRedirect(
      request,
      { authorizationEndpoint: config.authorizationEndpoint },
      AuthSession.makeRedirectUri({ scheme: 'orbit', path: 'oauthredirect' })
    ),
    'Google sign-in timed out. Try again.',
    AUTH_TIMEOUT_MS
  );

  const { code, codeVerifier } = validatedCode(request, result, id);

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
      'Google sign-in timed out. Try again.',
      AUTH_TIMEOUT_MS
    );
  } catch (error) {
    if (error instanceof ConnectionError) {
      throw error;
    }

    const detail = sanitizeConnectionMessage(error instanceof Error ? error.message : 'Unknown error');
    throw new ConnectionError('unauthorized', `Google sign-in failed. ${detail}`, id);
  }

  const stored = toStoredToken(id, exchanged, null);
  await writeStoredToken(userId, id, stored);

  try {
    await verifyToken(id, stored);
  } catch (error) {
    await deleteStoredToken(userId, id);
    throw error;
  }

  return getGoogleConnectionState(userId, id, false);
}

export async function disconnectGoogle(
  userId: number,
  id: GoogleConnectionId
): Promise<{ revoked: boolean; detail: string | null }> {
  const token = await readStoredToken(userId, id);
  let revoked = false;
  let detail: string | null = null;
  const config = getGoogleConfig();
  const revokeToken = token?.refreshToken || token?.accessToken;

  if (config && revokeToken) {
    try {
      await withBodyTimeout(
        AuthSession.revokeAsync(
          { clientId: config.clientId, token: revokeToken },
          { revocationEndpoint: config.revocationEndpoint }
        ),
        'Google revocation timed out. Try again.',
        AUTH_TIMEOUT_MS
      );
      revoked = true;
    } catch (error) {
      detail = sanitizeConnectionMessage(
        error instanceof Error ? error.message : 'Google revocation failed.'
      );
    }
  }

  await deleteStoredToken(userId, id);

  return {
    revoked,
    detail: detail ? `Removed on this device. ${detail}` : null,
  };
}

/** Lightweight, offline account identity for approval binding; never returns a token. */
export async function getGoogleConnectionIdentity(
  userId: number,
  id: GoogleConnectionId
): Promise<string | null> {
  const token = await readStoredToken(userId, id);
  return token?.email || null;
}

/**
 * One-time cleanup for the removed Google Calendar connection. It revokes the
 * old token when possible, deletes it in every case, and never touches Gmail or
 * Drive. Safe to call repeatedly; failures are swallowed by the caller.
 */
export async function removeLegacyGoogleCalendarConnection(
  userId: number
): Promise<{ revoked: boolean }> {
  const key = `orbit.connection.google.${userId}.google_calendar.v1`;
  let revoked = false;

  try {
    const raw = await SecureStore.getItemAsync(key);
    const token = parseStoredToken(raw);
    const config = getGoogleConfig();
    const revokeToken = token?.refreshToken || token?.accessToken;

    if (config && revokeToken) {
      try {
        await withBodyTimeout(
          AuthSession.revokeAsync(
            { clientId: config.clientId, token: revokeToken },
            { revocationEndpoint: config.revocationEndpoint }
          ),
          'Google revocation timed out. Try again.',
          AUTH_TIMEOUT_MS
        );
        revoked = true;
      } catch {
        // Best effort: removing the local token is the important part.
      }
    }
  } catch {
    // A missing or unreadable token must not block cleanup.
  }

  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // SecureStore may be unavailable during early boot; the token is unused.
  }

  return { revoked };
}

export async function clearGoogleConnections(userId: number): Promise<void> {
  await Promise.all(
    (Object.keys(CONNECTION_META) as GoogleConnectionId[]).map((id) =>
      deleteStoredToken(userId, id)
    )
  );
}

export function statusForGoogleError(
  error: unknown,
  id: GoogleConnectionId
): { status: ConnectionStatus; detail: string } {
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
    detail: sanitizeConnectionMessage(error instanceof Error ? error.message : 'Unknown error'),
  };
}

function baseState(id: GoogleConnectionId, config: GoogleConfig | null) {
  const meta = CONNECTION_META[id];

  return {
    id,
    provider: 'google' as const,
    label: meta.label,
    description: meta.description,
    configured: Boolean(config),
    expiresAt: null,
    lastCheckedAt: null,
    email: null,
    accountId: null,
    scopes: [] as string[],
    requiredScopes: meta.scopes,
    detail: null,
    unverified: false,
  };
}

export async function getGoogleConnectionState(
  userId: number,
  id: GoogleConnectionId,
  verify = true,
  signal?: AbortSignal | null
): Promise<ConnectionState> {
  const config = getGoogleConfig();
  const base = baseState(id, config);

  if (!config) {
    return {
      ...base,
      status: 'not_configured',
      detail: 'Set EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID to enable this integration.',
    };
  }

  try {
    const token = await resolveToken(userId, id, signal);

    if (!token) {
      return { ...base, status: 'disconnected' };
    }

    const scopes = token.scope
      ? grantedScopes(token.scope, base.requiredScopes)
      : [];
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
      detail:
        missing.length > 0
          ? `Some permissions are missing: ${missing.join(', ')}. Reconnect to grant them.`
          : token.lastError,
      unverified: !verify,
    };

    if (verify) {
      try {
        await verifyToken(id, token, signal);
      } catch (error) {
        await patchStoredToken(userId, id, {
          lastError: sanitizeConnectionMessage(
            error instanceof Error ? error.message : 'Connection check failed.'
          ),
        });

        const mapped = statusForGoogleError(error, id);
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
    const mapped = statusForGoogleError(error, id);
    return {
      ...base,
      status: mapped.status,
      detail: mapped.detail,
    };
  }
}

export async function listGoogleConnectionStates(
  userId: number,
  verify = true,
  signal?: AbortSignal | null
): Promise<ConnectionState[]> {
  const ids = Object.keys(CONNECTION_META) as GoogleConnectionId[];

  return Promise.all(
    ids.map((id) => getGoogleConnectionState(userId, id, verify, signal))
  );
}

/** Used by tool metadata (not by plugin JavaScript). */
export function requiredScopesForTool(
  id: GoogleConnectionId,
  action: 'read' | 'write'
): string[] {
  const scopes = connectionScopes(id);
  return action === 'read' ? scopes.slice(0, 1) : [...scopes];
}
