import { describe, expect, it } from 'vitest';

import { formatExactTime, formatSeparator, needsSeparator, SEPARATOR_GAP_MS } from './messageTime';

// Fixed clock and locale so the tests are deterministic on any machine.
const NOW = new Date(2026, 11, 12, 9, 0).getTime(); // Sat 12 Dec 2026, 09:00 local
const LOCALE = 'en-US';

function at(year: number, month: number, day: number, hour: number, minute: number): number {
  return new Date(year, month, day, hour, minute).getTime();
}

describe('needsSeparator', () => {
  it('anchors the first message', () => {
    expect(needsSeparator(null, { createdAt: NOW })).toBe(true);
  });

  it('stays quiet inside fifteen minutes', () => {
    expect(needsSeparator({ createdAt: NOW }, { createdAt: NOW + SEPARATOR_GAP_MS })).toBe(false);
  });

  it('shows after fifteen minutes', () => {
    expect(needsSeparator({ createdAt: NOW }, { createdAt: NOW + SEPARATOR_GAP_MS + 1 })).toBe(true);
  });

  it('shows on a day change even when the gap is small', () => {
    const lateToday = at(2026, 11, 12, 23, 59);
    const earlyTomorrow = at(2026, 11, 13, 0, 1);

    expect(needsSeparator({ createdAt: lateToday }, { createdAt: earlyTomorrow })).toBe(true);
  });

  it('never shows for an unknown time', () => {
    for (const createdAt of [0, -1, Number.NaN]) {
      expect(needsSeparator({ createdAt: NOW }, { createdAt })).toBe(false);
      expect(formatSeparator(createdAt, NOW, LOCALE)).toBe('');
    }
  });

  it('anchors the next message when the previous time is unknown', () => {
    expect(needsSeparator({ createdAt: 0 }, { createdAt: NOW })).toBe(true);
  });
});

describe('formatExactTime', () => {
  it('formats the full local date and time', () => {
    expect(formatExactTime(at(2026, 11, 12, 5, 48), LOCALE)).toBe('Dec 12, 2026, 5:48 AM');
  });

  it('returns nothing for an unknown time', () => {
    for (const createdAt of [0, -1, Number.NaN]) {
      expect(formatExactTime(createdAt, LOCALE)).toBe('');
    }
  });

  it('never renders an epoch sentinel as a 1970 date', () => {
    expect(formatExactTime(1, LOCALE)).toBe('');
    expect(formatSeparator(1, NOW, LOCALE)).toBe('');
  });
});

describe('formatSeparator', () => {
  it('formats today', () => {
    expect(formatSeparator(at(2026, 11, 12, 5, 48), NOW, LOCALE)).toBe('Today 5:48 AM');
  });

  it('formats yesterday', () => {
    expect(formatSeparator(at(2026, 11, 11, 17, 48), NOW, LOCALE)).toBe('Yesterday 5:48 PM');
  });

  it('formats within the week with the weekday', () => {
    // 8 Dec 2026 is a Tuesday.
    expect(formatSeparator(at(2026, 11, 8, 5, 48), NOW, LOCALE)).toBe('Tue 5:48 AM');
  });

  it('formats older dates with day and month', () => {
    expect(formatSeparator(at(2026, 10, 30, 5, 48), NOW, LOCALE)).toBe('Nov 30, 5:48 AM');
  });
});
