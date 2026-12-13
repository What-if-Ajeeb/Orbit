const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const WEEK_MS = 7 * 24 * HOUR_MS;

function dayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function timeLabel(date: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

/** Approved "Updated ..." line for an artifact card. Empty when time is unknown. */
export function formatUpdatedAt(timestamp: number, now = Date.now(), locale?: string): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return '';
  }

  const elapsed = Math.max(0, now - timestamp);

  if (elapsed < MINUTE_MS) {
    return 'Updated just now';
  }

  if (elapsed < HOUR_MS) {
    return `Updated ${Math.floor(elapsed / MINUTE_MS)} min ago`;
  }

  const date = new Date(timestamp);
  const time = timeLabel(date, locale);

  if (dayKey(timestamp) === dayKey(now)) {
    return `Updated ${time}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);

  if (dayKey(timestamp) === dayKey(yesterday.getTime())) {
    return 'Updated yesterday';
  }

  if (elapsed < WEEK_MS) {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
    return `Updated ${weekday} ${time}`;
  }

  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date);
  return `Updated ${day}`;
}
