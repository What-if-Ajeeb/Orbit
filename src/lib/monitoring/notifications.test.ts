import { describe, expect, it, vi } from 'vitest';

import {
  briefNotificationTime,
  isBriefDueAt,
  MONITOR_BRIEF_NOTIFICATION_ID,
} from './notifications';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

describe('monitoring notification schedule', () => {
  it('delivers a missed brief on the first worker run after the chosen time', () => {
    const morning = new Date(2026, 0, 2, 8, 0, 0).getTime();
    const noon = new Date(2026, 0, 2, 12, 0, 0).getTime();

    expect(isBriefDueAt(morning - 60_000, '08:00')).toBe(false);
    expect(isBriefDueAt(morning, '08:00')).toBe(true);
    expect(isBriefDueAt(noon, '08:00')).toBe(true);
  });

  it('moves a brief notification inside quiet hours to the window end', () => {
    const overnight = { enabled: true, start: '22:00', end: '07:00' };
    const daytime = { enabled: true, start: '13:00', end: '15:00' };

    expect(briefNotificationTime('08:00', overnight)).toBe('08:00');
    expect(briefNotificationTime('03:00', overnight)).toBe('07:00');
    expect(briefNotificationTime('23:30', overnight)).toBe('07:00');
    expect(briefNotificationTime('14:00', daytime)).toBe('15:00');
    expect(briefNotificationTime('16:00', daytime)).toBe('16:00');
    expect(briefNotificationTime('03:00', { ...overnight, enabled: false })).toBe('03:00');
  });

  it('uses one stable identifier so rescheduling replaces the old alarm', () => {
    expect(MONITOR_BRIEF_NOTIFICATION_ID).toBe('orbit-monitor-brief');
  });
});
