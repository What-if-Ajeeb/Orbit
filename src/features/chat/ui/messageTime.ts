import type { ChatMessage } from '@/engine/chat/chat-store';

import { hasKnownTime } from './messageGrouping';

/** A gap longer than this (or a new day) gets a centered separator. */
export const SEPARATOR_GAP_MS = 15 * 60 * 1000;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Epoch-era values are fixture sentinels, never a real message time. */
const MIN_DISPLAYABLE_TIME = Date.UTC(2000, 0, 1);

function isDisplayableTime(timestamp: number): boolean {
  return Number.isFinite(timestamp) && timestamp >= MIN_DISPLAYABLE_TIME;
}

type TimedMessage = Pick<ChatMessage, 'createdAt'>;

function dayKey(ms: number): string {
  const date = new Date(ms);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/**
 * Unknown times (a synthetic welcome row has `createdAt <= 0`) never produce a
 * separator and never a 1970 date.
 */
export function needsSeparator(previous: TimedMessage | null, next: TimedMessage): boolean {
  if (!hasKnownTime(next)) {
    return false;
  }

  if (!previous || !hasKnownTime(previous)) {
    return true;
  }

  if (next.createdAt - previous.createdAt > SEPARATOR_GAP_MS) {
    return true;
  }

  return dayKey(previous.createdAt) !== dayKey(next.createdAt);
}

/** Exact local date and time, for the long-press affordance. Empty when unknown. */
export function formatExactTime(timestamp: number, locale?: string): string {
  if (!isDisplayableTime(timestamp)) {
    return '';
  }

  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(timestamp));
}

/** "Today 5:48 AM", "Yesterday 5:48 PM", "Tue 5:48 AM", "30 Nov, 5:48 AM". */
export function formatSeparator(timestamp: number, now = Date.now(), locale?: string): string {
  if (!isDisplayableTime(timestamp)) {
    return '';
  }

  const date = new Date(timestamp);
  const time = new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);

  if (dayKey(timestamp) === dayKey(now)) {
    return `Today ${time}`;
  }

  if (dayKey(timestamp) === dayKey(new Date(now).setDate(new Date(now).getDate() - 1))) {
    return `Yesterday ${time}`;
  }

  if (now - timestamp < WEEK_MS && now >= timestamp) {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(date);
    return `${weekday} ${time}`;
  }

  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date);
  return `${day}, ${time}`;
}
