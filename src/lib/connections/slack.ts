import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

import { sanitizeConnectionMessage } from './google';
import {
  ConnectionError,
  type ConnectionState,
  type ConnectionStatus,
} from './types';

const AUTHORIZATION_ENDPOINT = 'https://slack.com/oauth/v2/authorize';
const TOKEN_ENDPOINT = 'https://slack.com/api/oauth.v2.user.access';
const VERIFY_URL = 'https://slack.com/api/auth.test';
const REVOKE_URL = 'https://slack.com/api/auth.revoke';
const REFRESH_MARGIN_MS = 60_000;
const API_TIMEOUT_MS = 20_000;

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

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function getEnv(name: string): string {
  const value = (process.env as Record<string, string | undefined>)?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

export function getSlackConfig(): SlackConfig | null {
  const clientId = getEnv('EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID');

  if (!clientId) {
    return null;
  }

  const redirectUri =
    getEnv('EXPO_PUBLIC_SLACK_REDIRECT_URI') ||
    AuthSession.makeRedirectUri({ scheme: 'orbit', path: 'oauthredirect' });

  return {
    clientId,
    redirectUri,
    authorizationEndpoint: AUTHORIZATION_ENDPOINT,
    tokenEndpoint: TOKEN_ENDPOINT,
  };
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

/** Google's redactor plus Slack's token prefixes, so tokens never reach UI or logs. */
function sanitizeSlackMessage(input: string, maxLength = 400): string {
  return sanitizeConnectionMessage(input, maxLength).replace(/xox[baprs]-[\w-]+/gi, '[redacted]');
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

  return {
    accessToken,
    refreshToken: token.refreshToken?.trim() || previous?.refreshToken || null,
    expiresAt:
      typeof token.expiresIn === 'number' && Number.isFinite(token.expiresIn)
        ? Date.now() + token.expiresIn * 1000
        : 0,
    scope: token.scope?.trim() || previous?.scope || SLACK_USER_SCOPES.join(','),
    email: token.email || previous?.email || null,
    teamId: token.teamId || previous?.teamId || null,
    lastError: null,
    updatedAt: Date.now(),
  };
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), API_TIMEOUT_MS);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ConnectionError('network', 'Slack did not respond in time. Try again.', 'slack');
    }

    throw new ConnectionError('network', 'Could not reach Slack. Check your connection.', 'slack');
  } finally {
    clearTimeout(timeout);
  }
}

function statusForSlackError(code: string, detail?: string): ConnectionError {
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

  return new ConnectionError(
    'api',
    sanitizeSlackMessage(detail || `Slack returned ${code || 'an error'}.`),
    'slack'
  );
}

async function fetchSlackJson(
  token: StoredSlackToken,
  url: string,
  init: RequestInit = {}
): Promise<JsonRecord> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token.accessToken}`);

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/x-www-form-urlencoded');
  }

  const response = await fetchWithTimeout(url, { ...init, headers });
  let data: unknown;

  try {
    data = await response.json();
  } catch {
    throw new ConnectionError('api', 'Slack returned an invalid response.', 'slack');
  }

  if (!isRecord(data)) {
    throw new ConnectionError('api', 'Slack returned an invalid response.', 'slack');
  }

  if (data.ok === false) {
    throw statusForSlackError(errorCode(data.error));
  }

  if (!response.ok) {
    throw new ConnectionError('api', `Slack returned HTTP ${response.status}.`, 'slack');
  }

  return data;
}

async function verifyToken(token: StoredSlackToken): Promise<void> {
  await fetchSlackJson(token, VERIFY_URL, { method: 'POST', body: '' });
}

function needsRefresh(token: StoredSlackToken): boolean {
  return token.expiresAt > 0 && token.expiresAt <= Date.now() + REFRESH_MARGIN_MS;
}

async function refreshToken(
  userId: number,
  token: StoredSlackToken,
  config: SlackConfig
): Promise<StoredSlackToken> {
  if (!token.refreshToken) {
    throw new ConnectionError('expired', 'Slack sign-in expired. Reconnect to continue.', 'slack');
  }

  try {
    const refreshed = await AuthSession.refreshAsync(
      { clientId: config.clientId, refreshToken: token.refreshToken },
      { tokenEndpoint: config.tokenEndpoint }
    );

    const next = toStoredToken(tokenLikeFromAuthSession(refreshed), token);
    await writeStoredToken(userId, next);
    return next;
  } catch (error) {
    if (error instanceof ConnectionError) {
      throw error;
    }

    const detail = sanitizeSlackMessage(error instanceof Error ? error.message : 'Unknown error');
    throw new ConnectionError(
      'expired',
      `Slack sign-in expired. Reconnect to continue. ${detail}`,
      'slack'
    );
  }
}

async function resolveToken(userId: number): Promise<StoredSlackToken | null> {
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

  return token;
}

/** Internal only: callers use slackApiJson so the token never leaves this module. */
async function getAuthorizedToken(userId: number): Promise<StoredSlackToken> {
  const token = await resolveToken(userId);

  if (!token) {
    throw new ConnectionError('unauthorized', 'Slack is not connected.', 'slack');
  }

  return token;
}

export async function slackApiJson<T>(
  userId: number,
  url: string,
  init: RequestInit = {}
): Promise<T> {
  const token = await getAuthorizedToken(userId);
  return (await fetchSlackJson(token, url, init)) as T;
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

  const result = await request.promptAsync({ authorizationEndpoint: config.authorizationEndpoint });

  if (result.type === 'cancel' || result.type === 'dismiss') {
    throw new ConnectionError('cancelled', 'Slack sign-in was cancelled.', 'slack');
  }

  if (result.type !== 'success' || !result.params?.code) {
    const detail = sanitizeSlackMessage(
      result.type === 'error' && typeof result.error === 'string'
        ? result.error
        : 'Slack sign-in failed.'
    );
    throw new ConnectionError('unauthorized', detail, 'slack');
  }

  if (!result.params.state || !request.state || result.params.state !== request.state) {
    throw new ConnectionError(
      'unauthorized',
      'Slack sign-in state did not match. Try again.',
      'slack'
    );
  }

  let exchanged;

  try {
    exchanged = await AuthSession.exchangeCodeAsync(
      {
        clientId: config.clientId,
        code: result.params.code,
        redirectUri: config.redirectUri,
        ...(request.codeVerifier
          ? { extraParams: { code_verifier: request.codeVerifier } }
          : {}),
      },
      { tokenEndpoint: config.tokenEndpoint }
    );
  } catch (error) {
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

export async function disconnectSlack(
  userId: number
): Promise<{ revoked: boolean; detail: string | null }> {
  const token = await readStoredToken(userId);
  const config = getSlackConfig();
  let revoked = false;
  let detail: string | null = null;

  if (config && token) {
    try {
      await fetchSlackJson(token, REVOKE_URL, {
        method: 'POST',
        body: `token=${encodeURIComponent(token.accessToken)}`,
      });
      revoked = true;
    } catch (error) {
      detail = sanitizeSlackMessage(
        error instanceof Error ? error.message : 'Slack revocation failed.'
      );
    }
  }

  await deleteStoredToken(userId);

  return {
    revoked,
    detail: detail ? `Removed on this device. ${detail}` : null,
  };
}

export async function clearSlackConnections(userId: number): Promise<void> {
  await deleteStoredToken(userId);
}

function statusForError(error: unknown): { status: ConnectionStatus; detail: string } {
  if (error instanceof ConnectionError) {
    return {
      status: error.kind === 'expired' ? 'expired' : 'error',
      detail: error.message,
    };
  }

  return {
    status: 'error',
    detail: sanitizeSlackMessage(error instanceof Error ? error.message : 'Unknown error'),
  };
}

export async function getSlackConnectionState(
  userId: number,
  verify = true
): Promise<ConnectionState> {
  const config = getSlackConfig();
  const base = {
    id: 'slack' as const,
    provider: 'slack' as const,
    label: SLACK_LABEL,
    description: SLACK_DESCRIPTION,
    configured: Boolean(config),
    expiresAt: null,
    lastCheckedAt: null,
    email: null,
    scopes: slackConnectionScopes(),
    detail: null,
  };

  if (!config) {
    return {
      ...base,
      status: 'not_configured',
      detail: 'Set EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID to enable this integration.',
    };
  }

  try {
    const token = await resolveToken(userId);

    if (!token) {
      return { ...base, status: 'disconnected' };
    }

    const scopes = token.scope
      ? token.scope.split(/[\s,]+/).filter(Boolean)
      : slackConnectionScopes();

    const state: ConnectionState = {
      ...base,
      status: 'connected',
      scopes,
      expiresAt: token.expiresAt || null,
      lastCheckedAt: Date.now(),
      email: token.email,
      detail: token.lastError,
    };

    if (verify) {
      await verifyToken(token);
    }

    return state;
  } catch (error) {
    const mapped = statusForError(error);
    return { ...base, status: mapped.status, detail: mapped.detail };
  }
}

export async function listSlackConnectionStates(
  userId: number,
  verify = true
): Promise<ConnectionState[]> {
  return [await getSlackConnectionState(userId, verify)];
}

/** Used by tool metadata (not by plugin JavaScript). */
export function requiredSlackScopesForTool(): string[] {
  return [...SLACK_USER_SCOPES];
}
