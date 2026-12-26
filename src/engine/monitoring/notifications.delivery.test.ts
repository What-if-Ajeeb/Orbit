import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MONITOR_NOTIFICATION_CHANNEL_ID,
  presentMonitorAlert,
  scheduleDailyBriefNotification,
} from '@/engine/monitoring/notifications';

const platform = vi.hoisted(() => ({ OS: 'android' as 'android' | 'ios' | 'web' }));

const mocks = vi.hoisted(() => {
  const granted = { granted: true, status: 'granted', canAskAgain: true };
  return {
    granted,
    getPermissionsAsync: vi.fn(async () => granted),
    requestPermissionsAsync: vi.fn(async () => granted),
    setNotificationChannelAsync: vi.fn(async () => null),
    scheduleNotificationAsync: vi.fn(async () => 'notification-1'),
    cancelScheduledNotificationAsync: vi.fn(async () => undefined),
  };
});

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', TIME_INTERVAL: 'timeInterval' },
  getPermissionsAsync: mocks.getPermissionsAsync,
  requestPermissionsAsync: mocks.requestPermissionsAsync,
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  scheduleNotificationAsync: mocks.scheduleNotificationAsync,
  cancelScheduledNotificationAsync: mocks.cancelScheduledNotificationAsync,
}));

describe('monitoring notification delivery', () => {
  beforeEach(() => {
    platform.OS = 'android';
    vi.clearAllMocks();
    mocks.getPermissionsAsync.mockResolvedValue(mocks.granted);
  });

  it('schedules the daily brief with the default sound on its Android channel', async () => {
    await expect(
      scheduleDailyBriefNotification('03:00', { enabled: true, start: '22:00', end: '07:00' })
    ).resolves.toBe(true);

    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'orbit-monitor-brief',
        content: expect.objectContaining({
          title: 'Orbit morning brief',
          sound: 'default',
        }),
        trigger: expect.objectContaining({
          type: 'daily',
          hour: 7,
          minute: 0,
          channelId: MONITOR_NOTIFICATION_CHANNEL_ID,
        }),
      })
    );
    expect(mocks.setNotificationChannelAsync).toHaveBeenCalledWith(
      MONITOR_NOTIFICATION_CHANNEL_ID,
      expect.not.objectContaining({ sound: expect.anything() })
    );
  });

  it('presents monitoring alerts with the default sound on its Android channel', async () => {
    await expect(
      presentMonitorAlert({ fingerprint: 'fp-1', title: 'Needs attention', body: 'Overdue task' })
    ).resolves.toBe(true);

    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'monitor-fp-1',
        content: expect.objectContaining({
          title: 'Needs attention',
          body: 'Overdue task',
          sound: 'default',
        }),
        trigger: expect.objectContaining({
          type: 'date',
          channelId: MONITOR_NOTIFICATION_CHANNEL_ID,
        }),
      })
    );
  });

  it('skips alerts when notification permission is missing', async () => {
    mocks.getPermissionsAsync.mockResolvedValue({
      granted: false,
      status: 'denied',
      canAskAgain: false,
    });

    await expect(
      presentMonitorAlert({ fingerprint: 'fp-1', title: 'Needs attention', body: 'Overdue task' })
    ).resolves.toBe(false);

    expect(mocks.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
