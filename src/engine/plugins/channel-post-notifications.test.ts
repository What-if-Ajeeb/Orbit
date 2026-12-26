import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PLUGIN_POST_NOTIFICATION_CHANNEL_ID,
  presentPluginPostNotification,
} from '@/engine/plugins/channel-post-notifications';

const platform = vi.hoisted(() => ({ OS: 'android' as 'android' | 'ios' | 'web' }));

const mocks = vi.hoisted(() => {
  const granted = { granted: true, status: 'granted', canAskAgain: true };
  return {
    granted,
    getPermissionsAsync: vi.fn(async () => granted),
    setNotificationChannelAsync: vi.fn(async () => null),
    scheduleNotificationAsync: vi.fn(async () => 'notification-1'),
  };
});

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', TIME_INTERVAL: 'timeInterval' },
  getPermissionsAsync: mocks.getPermissionsAsync,
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  scheduleNotificationAsync: mocks.scheduleNotificationAsync,
}));

describe('plugin post notifications', () => {
  beforeEach(() => {
    platform.OS = 'android';
    vi.clearAllMocks();
    mocks.getPermissionsAsync.mockResolvedValue(mocks.granted);
  });

  it('schedules a plugin post with the default sound on its Android channel', async () => {
    await expect(
      presentPluginPostNotification({
        pluginId: 'test.plugin',
        channelId: 'builds',
        conversationId: 7,
        title: 'Build finished',
        body: 'All checks passed',
        url: '/plugins/test.plugin',
      })
    ).resolves.toBe(true);

    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Build finished',
          body: 'All checks passed',
          sound: 'default',
          data: expect.objectContaining({ kind: 'plugin-post', url: '/plugins/test.plugin' }),
        }),
        trigger: expect.objectContaining({
          type: 'date',
          channelId: PLUGIN_POST_NOTIFICATION_CHANNEL_ID,
        }),
      })
    );
    expect(mocks.setNotificationChannelAsync).toHaveBeenCalledWith(
      PLUGIN_POST_NOTIFICATION_CHANNEL_ID,
      expect.not.objectContaining({ sound: expect.anything() })
    );
  });

  it('respects quiet hours and missing permission', async () => {
    await expect(
      presentPluginPostNotification({
        pluginId: 'test.plugin',
        channelId: 'builds',
        conversationId: 7,
        title: 'Build finished',
        body: 'All checks passed',
        url: null,
        quietHours: { enabled: true, start: '22:00', end: '07:00' },
        now: new Date(2026, 0, 2, 23, 0, 0).getTime(),
      })
    ).resolves.toBe(false);

    mocks.getPermissionsAsync.mockResolvedValue({
      granted: false,
      status: 'denied',
      canAskAgain: false,
    });

    await expect(
      presentPluginPostNotification({
        pluginId: 'test.plugin',
        channelId: 'builds',
        conversationId: 7,
        title: 'Build finished',
        body: 'All checks passed',
        url: null,
        now: new Date(2026, 0, 2, 12, 0, 0).getTime(),
      })
    ).resolves.toBe(false);

    expect(mocks.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
