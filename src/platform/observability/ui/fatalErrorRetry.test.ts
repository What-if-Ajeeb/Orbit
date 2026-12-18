import { describe, expect, it } from 'vitest';

import { MAX_RETRIES, RETRY_WINDOW_MS, nextRetryState, type RetryState } from './fatalErrorRetry';

const empty: RetryState = { key: null, at: 0, attempts: 0, canRetry: true };
const error = { message: 'Boom', stack: 'Error: Boom\n  at Child' };

describe('nextRetryState', () => {
  it('counts the same error inside the window and stops after the retry cap', () => {
    let state = nextRetryState(empty, error, 1_000);
    expect(state.attempts).toBe(1);
    expect(state.canRetry).toBe(true);

    for (let attempt = 2; attempt <= MAX_RETRIES + 1; attempt += 1) {
      state = nextRetryState(state, error, 1_000 + attempt);
    }

    expect(state.attempts).toBe(MAX_RETRIES + 1);
    expect(state.canRetry).toBe(false);
  });

  it('resets for a different error or after the window', () => {
    const first = nextRetryState(empty, error, 1_000);
    const other = nextRetryState(first, { message: 'Different' }, 1_100);
    const later = nextRetryState(first, error, 1_000 + RETRY_WINDOW_MS + 1);

    expect(other.attempts).toBe(1);
    expect(later.attempts).toBe(1);
  });
});
