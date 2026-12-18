/**
 * Static colors for crash surfaces that render above the app's providers.
 * Keep this file dependency-free: it must work before ThemeProvider mounts.
 */
export const ERROR_PALETTE = {
  dark: {
    background: '#121212',
    surface: '#1E1E1D',
    text: '#ECECEA',
    muted: '#A19F9A',
    faint: '#8E8C87',
    border: 'rgba(255, 255, 255, 0.12)',
    danger: '#F0707F',
    accent: '#D97757',
  },
  light: {
    background: '#FAF9F5',
    surface: '#FFFFFF',
    text: '#141413',
    muted: '#5E5D59',
    faint: '#6B6A65',
    border: 'rgba(20, 20, 19, 0.12)',
    danger: '#B83243',
    accent: '#B5502F',
  },
} as const;

export type ErrorPalette = (typeof ERROR_PALETTE)[keyof typeof ERROR_PALETTE];

/**
 * Conservative, dependency-free redaction for crash text. Covers common keys,
 * tokens, passwords and card numbers without importing the engine.
 */
export function redactCrashText(value: string): string {
  return value
    .replace(
      /\b(?:sk-|ghp_|gho_|github_pat_|xox[baprs]-|AKIA)[A-Za-z0-9_-]{8,}\b/g,
      '[redacted]'
    )
    .replace(/\b\d{4}[ -]?\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, '[redacted card]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted email]')
    .replace(/(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^\s:]+/g, '[redacted path]')
    .replace(/(?<!\d)(?:\+?\d[\d ().-]{8,}\d)(?!\d)/g, '[redacted number]')
    .replace(
      /\b(password|passwd|token|secret|api[_ -]?key)\b\s*[:=]\s*\S+/gi,
      '$1=[redacted]'
    )
    .replace(
      /\b(content|prompt|reply|transcript|chat)\b\s*[:=]\s*(["']).*?\2/gi,
      '$1=[redacted]'
    );
}

/** Turns anything thrown into text the crash screen can show. */
export function describeThrown(value: unknown): { message: string; stack?: string } {
  if (value instanceof Error) {
    return { message: value.message || value.name, stack: value.stack };
  }

  if (typeof value === 'string') {
    return { message: value };
  }

  if (value === undefined) {
    return { message: 'Thrown value: undefined' };
  }

  if (value === null) {
    return { message: 'Thrown value: null' };
  }

  if (typeof value === 'object') {
    try {
      return { message: `Thrown object: ${JSON.stringify(value)}` };
    } catch {
      return { message: 'Thrown object (could not be serialized)' };
    }
  }

  return { message: `Thrown ${typeof value}: ${String(value)}` };
}
