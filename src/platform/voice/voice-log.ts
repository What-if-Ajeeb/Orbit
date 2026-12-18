const TAG = '[ORBIT-VOICE]';

/** Temporary trace logging for the voice-mode root-cause pass. */
export function voiceLog(step: string, details?: unknown): void {
  if (details === undefined) {
    console.log(`${TAG} ${step}`);
  } else {
    console.log(`${TAG} ${step}`, details);
  }
}

export function voiceError(step: string, error: unknown): void {
  const value = error as { code?: unknown; message?: unknown; stack?: unknown };
  console.error(`${TAG} ${step}`, {
    code: value?.code,
    message: value?.message ?? String(error),
    stack: value?.stack,
  });
}
