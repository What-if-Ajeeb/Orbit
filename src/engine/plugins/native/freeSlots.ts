export type Interval = { start: number; end: number };

function startOfDay(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function nextLocalDay(dayStart: number): number {
  const date = new Date(dayStart);
  date.setDate(date.getDate() + 1);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function atHour(dayStart: number, hour: number): number {
  const date = new Date(dayStart);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

/** Free gaps inside working hours, across days, from real busy intervals. */
export function findFreeSlots({
  from,
  to,
  busy,
  durationMs,
  dayStartHour = 9,
  dayEndHour = 18,
  limit = 20,
}: {
  from: number;
  to: number;
  busy: readonly Interval[];
  durationMs: number;
  dayStartHour?: number;
  dayEndHour?: number;
  limit?: number;
}): Interval[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    throw new Error('The search window must have a start before its end.');
  }
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    throw new Error('durationMinutes must be positive.');
  }
  if (dayStartHour < 0 || dayEndHour > 24 || dayEndHour <= dayStartHour) {
    throw new Error('Working hours are invalid.');
  }

  const slots: Interval[] = [];
  let day = startOfDay(from);

  while (day <= to && slots.length < limit) {
    const windowStart = Math.max(from, atHour(day, dayStartHour));
    const windowEnd = Math.min(to, atHour(day, dayEndHour));

    if (windowEnd <= windowStart) {
      day = nextLocalDay(day);
      continue;
    }

    const dayBusy = busy
      .map((interval) => ({
        start: Math.max(windowStart, interval.start),
        end: Math.min(windowEnd, interval.end),
      }))
      .filter((interval) => interval.end > interval.start)
      .sort((left, right) => left.start - right.start);

    let cursor = windowStart;

    for (const interval of dayBusy) {
      if (interval.start - cursor >= durationMs) {
        slots.push({ start: cursor, end: cursor + durationMs });
        if (slots.length >= limit) return slots;
      }

      cursor = Math.max(cursor, interval.end);
    }

    if (windowEnd - cursor >= durationMs) {
      slots.push({ start: cursor, end: cursor + durationMs });
    }

    day = nextLocalDay(day);
  }

  return slots;
}
