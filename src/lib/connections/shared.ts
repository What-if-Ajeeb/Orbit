import { ConnectionError } from './types';

export const API_TIMEOUT_MS = 20_000;
export const REFRESH_MARGIN_MS = 60_000;
export const AUTH_TIMEOUT_MS = 120_000;

/** Environment values are build-time constants; read and trim them once. */
export function getConnectionEnv(name: string): string {
  const value = (process.env as Record<string, string | undefined>)?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Providers require an HTTPS callback. The hosted page forwards the response
 * to the app's registered `orbit` scheme, which is used only as the browser
 * return URL and never as the provider-registered redirect URI.
 */
export const OAUTH_PROVIDER_REDIRECT_URI =
  'https://what-if-ajeeb.github.io/Orbit/oauth/callback.html';

/**
 * Accepts the provider's HTTPS callback and the app's custom-scheme return
 * URL. Query and fragment components are rejected so a forged callback cannot
 * be injected through build-time configuration.
 */
export function validateRedirectUri(uri: string, scheme = 'orbit'): string {
  const clean = uri.trim();

  if (!clean) {
    throw new ConnectionError('not_configured', 'OAuth redirect URI is missing.');
  }

  let parsed: URL;

  try {
    parsed = new URL(clean);
  } catch {
    throw new ConnectionError('not_configured', 'OAuth redirect URI is not a valid URL.');
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ConnectionError('not_configured', 'OAuth redirect URI has an unexpected shape.');
  }

  if (parsed.protocol === `${scheme}:`) {
    if (!parsed.hostname || parsed.pathname.length > 120) {
      throw new ConnectionError('not_configured', 'OAuth redirect URI has an unexpected shape.');
    }

    return clean;
  }

  if (parsed.protocol === 'https:' && parsed.hostname && parsed.pathname.length <= 200) {
    return clean;
  }

  throw new ConnectionError(
    'not_configured',
    `OAuth redirect URI must use HTTPS or the ${scheme}:// scheme.`
  );
}

type PromptableAuthRequest<TDiscovery, TResult> = {
  redirectUri: string;
  makeAuthUrlAsync(discovery: TDiscovery): Promise<string>;
  promptAsync(discovery: TDiscovery, options: { url: string }): Promise<TResult>;
};

/**
 * App-side deep link used after the HTTPS provider callback forwards the
 * authorization response. Providers never see this URI; only the browser
 * return path does.
 */
export function appOAuthRedirectUri(scheme = "orbit"): string {
  // Prefer expo-auth-session when available so path / query match the runtime.
  try {
    // Lazy require avoids a hard cycle with google/slack modules in tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const AuthSession = require("expo-auth-session") as typeof import("expo-auth-session");
    return AuthSession.makeRedirectUri({ scheme, path: "oauthredirect" });
  } catch {
    return `${scheme}://oauthredirect`;
  }
}

/**
 * Sends the provider to its registered HTTPS callback, but asks the browser
 * to return to the app through the custom scheme once that callback forwards
 * the response. The provider redirect URI is restored for the code exchange.
 */
export async function promptWithAppRedirect<TDiscovery, TResult>(
  request: PromptableAuthRequest<TDiscovery, TResult>,
  discovery: TDiscovery,
  appRedirectUri: string
): Promise<TResult> {
  const authUrl = await request.makeAuthUrlAsync(discovery);
  const providerRedirectUri = request.redirectUri;
  request.redirectUri = appRedirectUri;

  try {
    return await request.promptAsync(discovery, { url: authUrl });
  } finally {
    request.redirectUri = providerRedirectUri;
  }
}

/** Redacts bearer tokens and secret-like assignments without changing content length. */
export function redactConnectionText(input: string): string {
  return input
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(
      /(token|secret|password|passwd|api[-_]?key|authorization)\s*[:=]\s*([^,\s&]+)/gi,
      '$1=[redacted]'
    );
}

/** Redacts and bounds error detail for logs and UI messages. */
export function sanitizeConnectionMessage(input: string, maxLength = 400): string {
  return redactConnectionText(input).slice(0, maxLength);
}

/** Google's redactor plus Slack's token prefixes, so tokens never reach UI or logs. */
export function sanitizeSlackMessage(input: string, maxLength = 400): string {
  return sanitizeConnectionMessage(input, maxLength).replace(/xox[baprs]-[\w-]+/gi, '[redacted]');
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Map<string, number>(
  Array.from(BASE64_ALPHABET).map((character, index) => [character, index])
);

export function utf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';

  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }

  let output = '';

  for (let index = 0; index < binary.length; index += 3) {
    const first = binary.charCodeAt(index);
    const second = index + 1 < binary.length ? binary.charCodeAt(index + 1) : -1;
    const third = index + 2 < binary.length ? binary.charCodeAt(index + 2) : -1;
    const triplet = (first << 16) | ((second < 0 ? 0 : second) << 8) | (third < 0 ? 0 : third);

    output += BASE64_ALPHABET[(triplet >> 18) & 63];
    output += BASE64_ALPHABET[(triplet >> 12) & 63];
    output += second < 0 ? '=' : BASE64_ALPHABET[(triplet >> 6) & 63];
    output += third < 0 ? '=' : BASE64_ALPHABET[triplet & 63];
  }

  return output.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Strict base64url decode: malformed characters are rejected, not silently zeroed. */
export function base64UrlToUtf8(input: string): string {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/');

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    throw new Error('Invalid base64url input.');
  }

  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const bytes: number[] = [];

  for (let index = 0; index < padded.length; index += 4) {
    const first = BASE64_LOOKUP.get(padded[index]);
    const second = BASE64_LOOKUP.get(padded[index + 1]);
    const thirdChar = padded[index + 2];
    const fourthChar = padded[index + 3];

    if (first === undefined || second === undefined) {
      throw new Error('Invalid base64url input.');
    }

    const third = thirdChar === '=' ? -1 : BASE64_LOOKUP.get(thirdChar);
    const fourth = fourthChar === '=' ? -1 : BASE64_LOOKUP.get(fourthChar);

    if (third === undefined || fourth === undefined) {
      throw new Error('Invalid base64url input.');
    }

    const triplet = (first << 18) | (second << 12) | ((third < 0 ? 0 : third) << 6) | (fourth < 0 ? 0 : fourth);

    bytes.push((triplet >> 16) & 255);

    if (third >= 0) {
      bytes.push((triplet >> 8) & 255);
    }

    if (fourth >= 0) {
      bytes.push(triplet & 255);
    }
  }

  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Reads a Google OIDC id_token payload locally; no extra network call. */
export function decodeJwtPayload(token: string | null | undefined): Record<string, unknown> | null {
  if (!token || typeof token !== 'string') {
    return null;
  }

  const parts = token.split('.');

  if (parts.length < 2) {
    return null;
  }

  try {
    const decoded: unknown = JSON.parse(base64UrlToUtf8(parts[1]));
    return decoded && typeof decoded === 'object' && !Array.isArray(decoded)
      ? (decoded as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * fetch's AbortSignal only covers headers; body reads are bounded separately.
 * Callers keep one timeout for the whole request lifecycle.
 */
export async function withBodyTimeout<T>(
  read: Promise<T>,
  message: string,
  timeoutMs = API_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ConnectionError('network', message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

export function makeTimeoutSignal(
  timeoutMs: number,
  external?: AbortSignal | null
): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();

  if (external) {
    if (external.aborted) {
      controller.abort();
    } else {
      external.addEventListener('abort', onAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cancel: () => {
      clearTimeout(timer);
      external?.removeEventListener('abort', onAbort);
    },
  };
}

export function abortError(provider: string, timeoutMs = API_TIMEOUT_MS): ConnectionError {
  return new ConnectionError(
    'network',
    `${provider} did not respond in time. Try again.`
  );
}

/** Coalesces concurrent async work for the same key into one in-flight promise. */
export class SingleFlight {
  private readonly inflight = new Map<string, Promise<unknown>>();

  async run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);

    if (existing) {
      return existing as Promise<T>;
    }

    const promise = Promise.resolve().then(task);
    this.inflight.set(key, promise);

    try {
      return await promise;
    } finally {
      if (this.inflight.get(key) === promise) {
        this.inflight.delete(key);
      }
    }
  }
}

export type RetryOptions = {
  retries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  signal?: AbortSignal | null;
};

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ConnectionError('network', 'Request cancelled.'));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ConnectionError('network', 'Request cancelled.'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Bounded exponential backoff for idempotent reads only. The caller decides
 * which errors are retryable; writes never use this helper.
 */
export async function withRetry<T>(task: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const retries = Math.min(Math.max(options.retries ?? 2, 0), 4);
  const baseDelayMs = Math.min(Math.max(options.baseDelayMs ?? 400, 100), 2_000);
  const maxDelayMs = Math.min(Math.max(options.maxDelayMs ?? 3_000, baseDelayMs), 10_000);
  const shouldRetry = options.shouldRetry ?? defaultRetryable;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;

      if (attempt >= retries || !shouldRetry(error, attempt)) {
        throw error;
      }

      const delay = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);
      await sleep(delay, options.signal);
    }
  }

  throw lastError;
}

export function defaultRetryable(error: unknown): boolean {
  if (!(error instanceof ConnectionError)) {
    return false;
  }

  if (error.kind === 'network') {
    return true;
  }

  return error.kind === 'rate_limited';
}

export function retryAfterMs(value: string | null): number | null {
  if (!value) {
    return null;
  }

  const seconds = Number(value.trim());

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1_000, 10_000);
  }

  const date = new Date(value);

  if (!Number.isNaN(date.getTime())) {
    return Math.min(Math.max(date.getTime() - Date.now(), 0), 10_000);
  }

  return null;
}

/** Reports only scopes the provider actually granted, never the requested superset. */
export function grantedScopes(granted: string | null | undefined, requested: string[]): string[] {
  if (typeof granted !== 'string' || !granted.trim()) {
    return [];
  }

  const allowed = new Set(requested.map((scope) => scope.trim().toLowerCase()));
  const scopes = granted
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter((scope) => scope && allowed.has(scope.toLowerCase()));

  return Array.from(new Set(scopes));
}

export function missingScopes(granted: string[], requested: string[]): string[] {
  const have = new Set(granted.map((scope) => scope.toLowerCase()));
  return requested.filter((scope) => !have.has(scope.toLowerCase()));
}
