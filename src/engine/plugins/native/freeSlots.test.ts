import { afterEach, describe, expect, it } from 'vitest';

import { findFreeSlots } from './freeSlots';

const DAY = new Date(2026, 11, 19, 0, 0, 0, 0).getTime();
const at = (hour: number, minute = 0) => new Date(2026, 11, 19, hour, minute).getTime();

const originalTz = process.env.TZ;

afterEach(() => {
  process.env.TZ = originalTz;
});

describe('findFreeSlots', () => {
  it('finds gaps around meetings inside working hours', () => {
    const slots = findFreeSlots({
      from: at(9),
      to: at(18),
      busy: [
        { start: at(10), end: at(11) },
        { start: at(14), end: at(15, 30) },
      ],
      durationMs: 30 * 60_000,
    });

    expect(slots[0]).toEqual({ start: at(9), end: at(9, 30) });
    expect(slots).toContainEqual({ start: at(11), end: at(11, 30) });
    expect(slots).toContainEqual({ start: at(15, 30), end: at(16) });
  });

  it('merges overlapping busy intervals', () => {
    const slots = findFreeSlots({
      from: at(9),
      to: at(12),
      busy: [
        { start: at(9), end: at(10) },
        { start: at(9, 30), end: at(11) },
      ],
      durationMs: 60 * 60_000,
    });

    expect(slots).toEqual([{ start: at(11), end: at(12) }]);
  });

  it('respects the working-hours window and caps results', () => {
    const slots = findFreeSlots({
      from: DAY,
      to: DAY + 2 * 86_400_000,
      busy: [],
      durationMs: 60 * 60_000,
      dayStartHour: 9,
      dayEndHour: 10,
      limit: 2,
    });

    expect(slots).toHaveLength(2);
    expect(new Date(slots[0].start).getHours()).toBe(9);
  });

  it('rejects an inverted window', () => {
    expect(() =>
      findFreeSlots({ from: at(18), to: at(9), busy: [], durationMs: 1 })
    ).toThrow(/start before/);
  });

  it('steps through local calendar days across a DST fall-back', () => {
    process.env.TZ = 'America/New_York';
    const from = new Date(2026, 10, 1, 0, 0, 0, 0).getTime();
    const to = new Date(2026, 10, 3, 0, 0, 0, 0).getTime();
    const slots = findFreeSlots({
      from,
      to,
      busy: [],
      durationMs: 60 * 60_000,
      dayStartHour: 9,
      dayEndHour: 10,
      limit: 10,
    });

    expect(slots).toHaveLength(2);
    expect(slots.map((slot) => new Date(slot.start).getDate())).toEqual([1, 2]);
    expect(slots.map((slot) => new Date(slot.start).getHours())).toEqual([9, 9]);
  });
});
