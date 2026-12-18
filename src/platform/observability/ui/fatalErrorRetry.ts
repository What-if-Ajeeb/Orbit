export const RETRY_WINDOW_MS = 5_000;
export const MAX_RETRIES = 3;

export type RetryState = {
  key: string | null;
  at: number;
  attempts: number;
  canRetry: boolean;
};

export function errorKey(error: { message: string; stack?: string }): string {
  return `${error.message}\n${(error.stack ?? '').split('\n')[0] ?? ''}`;
}

/** Counts the same error recurring inside the retry window. */
export function nextRetryState(
  previous: RetryState,
  error: { message: string; stack?: string },
  now: number
): RetryState {
  const key = errorKey(error);
  const attempts =
    previous.key === key && now - previous.at <= RETRY_WINDOW_MS
      ? previous.attempts + 1
      : 1;

  return {
    key,
    at: now,
    attempts,
    canRetry: attempts <= MAX_RETRIES,
  };
}
