import { useEffect, useRef, useState } from 'react';

/**
 * Returns `value`, but publishes changes at most once per `intervalMs`.
 * The first change waits out the interval since mount; later changes keep the
 * latest value on the trailing edge. Used so a fast stream cannot repaint the
 * chat bar on every token.
 */
export function useThrottledValue<T>(value: T, intervalMs: number): T {
  const [throttled, setThrottled] = useState(value);
  const pending = useRef(value);
  const published = useRef(value);
  const lastPublishedAt = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    pending.current = value;

    if (Object.is(published.current, value)) {
      return;
    }

    const now = Date.now();
    // The first change is immediate; after that, one update per interval.
    const elapsed =
      lastPublishedAt.current === null ? intervalMs : now - lastPublishedAt.current;

    if (elapsed >= intervalMs) {
      published.current = value;
      lastPublishedAt.current = now;
      setThrottled(value);
      return;
    }

    if (timer.current !== null) {
      return;
    }

    timer.current = setTimeout(() => {
      timer.current = null;
      published.current = pending.current;
      lastPublishedAt.current = Date.now();
      setThrottled(pending.current);
    }, intervalMs - elapsed);
  }, [intervalMs, value]);

  useEffect(
    () => () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
    },
    []
  );

  return throttled;
}
