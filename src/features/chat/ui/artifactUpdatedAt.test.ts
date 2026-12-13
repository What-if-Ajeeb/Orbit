import { describe, expect, it } from 'vitest';

import { formatUpdatedAt } from './artifactUpdatedAt';

// Sat 12 Dec 2026, 09:00 local. Fixed clock and locale keep this deterministic.
const NOW = new Date(2026, 11, 12, 9, 0).getTime();
const LOCALE = 'en-US';

function at(year: number, month: number, day: number, hour: number, minute: number): number {
  return new Date(year, month, day, hour, minute).getTime();
}

describe('formatUpdatedAt', () => {
  it('says just now under one minute', () => {
    expect(formatUpdatedAt(NOW - 30_000, NOW, LOCALE)).toBe('Updated just now');
  });

  it('counts minutes under one hour', () => {
    expect(formatUpdatedAt(NOW - 5 * 60_000, NOW, LOCALE)).toBe('Updated 5 min ago');
    expect(formatUpdatedAt(NOW - 59 * 60_000, NOW, LOCALE)).toBe('Updated 59 min ago');
  });

  it('shows the time later the same day', () => {
    expect(formatUpdatedAt(at(2026, 11, 12, 5, 48), NOW, LOCALE)).toBe('Updated 5:48 AM');
  });

  it('says yesterday without a time', () => {
    expect(formatUpdatedAt(at(2026, 11, 11, 17, 48), NOW, LOCALE)).toBe('Updated yesterday');
  });

  it('shows the weekday within the week', () => {
    // 9 Dec 2026 is a Wednesday.
    expect(formatUpdatedAt(at(2026, 11, 9, 5, 48), NOW, LOCALE)).toBe('Updated Wed 5:48 AM');
  });

  it('shows day and month when older', () => {
    expect(formatUpdatedAt(at(2026, 10, 30, 5, 48), NOW, LOCALE)).toBe('Updated Nov 30');
  });

  it('returns nothing for an unknown time', () => {
    for (const timestamp of [0, -1, Number.NaN]) {
      expect(formatUpdatedAt(timestamp, NOW, LOCALE)).toBe('');
    }
  });
});
