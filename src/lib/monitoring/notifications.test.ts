import { describe, expect, it, vi } from 'vitest';

import { isBriefDueAt, MONITOR_BRIEF_NOTIFICATION_ID } from './notifications';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

describe('monitoring notification schedule', () => {
  it('delivers a missed brief on the first worker run after the chosen time', () => {
    const morning = new Date(2026, 0, 2, 8, 0, 0).getTime();
    const noon = new Date(2026, 0, 2, 12, 0, 0).getTime();

    expect(isBriefDueAt(morning - 60_000, '08:00')).toBe(false);
    expect(isBriefDueAt(morning, '08:00')).toBe(true);
    expect(isBriefDueAt(noon, '08:00')).toBe(true);
  });

  it('uses one stable identifier so rescheduling replaces the old alarm', () => {
    expect(MONITOR_BRIEF_NOTIFICATION_ID).toBe('orbit-monitor-brief');
  });
});
