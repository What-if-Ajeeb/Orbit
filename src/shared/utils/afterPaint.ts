/**
 * Schedules non-critical background work after the first frame has painted.
 *
 * React Native 0.88 removed InteractionManager, so this waits two animation
 * frames (commit + paint) and then a timer. The returned canceller prevents a
 * queued task from running after an effect has been cleaned up.
 */
export function scheduleAfterPaint(task: () => void, delayMs = 0): () => void {
  let cancelled = false;
  let firstFrame: number | null = null;
  let secondFrame: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  firstFrame = requestAnimationFrame(() => {
    firstFrame = null;

    if (cancelled) {
      return;
    }

    secondFrame = requestAnimationFrame(() => {
      secondFrame = null;

      if (cancelled) {
        return;
      }

      timer = setTimeout(
        () => {
          timer = null;

          if (!cancelled) {
            task();
          }
        },
        Math.max(0, delayMs)
      );
    });
  });

  return () => {
    cancelled = true;

    if (firstFrame !== null) {
      cancelAnimationFrame(firstFrame);
    }

    if (secondFrame !== null) {
      cancelAnimationFrame(secondFrame);
    }

    if (timer !== null) {
      clearTimeout(timer);
    }
  };
}
