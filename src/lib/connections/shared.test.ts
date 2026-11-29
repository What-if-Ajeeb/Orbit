import { describe, expect, it, vi } from 'vitest';

import { ConnectionError } from './types';
import {
  SingleFlight,
  decodeJwtPayload,
  defaultRetryable,
  grantedScopes,
  missingScopes,
  retryAfterMs,
  sanitizeConnectionMessage,
  sanitizeSlackMessage,
  validateRedirectUri,
  withRetry,
} from './shared';

describe('connection helpers', () => {
  it('redacts bearer tokens, secret assignments and Slack token prefixes', () => {
    expect(sanitizeConnectionMessage('Bearer abc123 api_key=super-secret')).toBe(
      'Bearer [redacted] api_key=[redacted]'
    );
    expect(sanitizeSlackMessage('error xoxp-abc')).toBe('error [redacted]');
  });

  it('accepts only app-scheme or local development redirect URIs', () => {
    expect(validateRedirectUri('orbit://oauthredirect')).toBe('orbit://oauthredirect');
    expect(validateRedirectUri('https://localhost:19006/--/oauthredirect')).toBe(
      'https://localhost:19006/--/oauthredirect'
    );
    expect(() => validateRedirectUri('https://evil.example/callback')).toThrow(ConnectionError);
    expect(() => validateRedirectUri('orbit://oauthredirect?code=forged')).toThrow(ConnectionError);
  });

  it('decodes only well-formed base64url JWT payloads', () => {
    const payload = Buffer.from(JSON.stringify({ email: 'user@example.com' })).toString('base64url');
    expect(decodeJwtPayload(`header.${payload}.signature`)).toEqual({ email: 'user@example.com' });
    expect(decodeJwtPayload('header.!!!.signature')).toBeNull();
  });

  it('reports only granted scopes and the scopes still missing', () => {
    const requested = ['channels:read', 'channels:history'];
    const granted = grantedScopes('channels:read,groups:read', requested);

    expect(granted).toEqual(['channels:read']);
    expect(missingScopes(granted, requested)).toEqual(['channels:history']);
  });

  it('bounds Retry-After values', () => {
    expect(retryAfterMs('2')).toBe(2_000);
    expect(retryAfterMs('999999')).toBe(10_000);
    expect(retryAfterMs('not-a-date')).toBeNull();
  });

  it('coalesces concurrent work for the same key', async () => {
    const flight = new SingleFlight();
    const task = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return 'value';
    });

    const [first, second] = await Promise.all([
      flight.run('refresh', task),
      flight.run('refresh', task),
    ]);

    expect(first).toBe('value');
    expect(second).toBe('value');
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('retries retryable reads and stops after a non-retryable error', async () => {
    const retryable = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new ConnectionError('network', 'offline'))
      .mockResolvedValue('ok');
    const permanent = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new ConnectionError('unauthorized', 'denied'));

    await expect(withRetry(retryable, { retries: 1, baseDelayMs: 100 })).resolves.toBe('ok');
    expect(retryable).toHaveBeenCalledTimes(2);
    expect(defaultRetryable(new ConnectionError('rate_limited', 'slow'))).toBe(true);

    await expect(withRetry(permanent, { retries: 1, baseDelayMs: 100 })).rejects.toMatchObject({
      kind: 'unauthorized',
    });
    expect(permanent).toHaveBeenCalledTimes(1);
  });
});
