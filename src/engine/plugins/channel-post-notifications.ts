import { Platform } from 'react-native';

import { isInQuietHours } from '@/engine/monitoring/notifications';
import type { QuietHours } from '@/engine/monitoring/types';

export const PLUGIN_POST_NOTIFICATION_CHANNEL_ID = 'orbit-plugin-posts';

type NotificationsModule = typeof import('expo-notifications');

async function getNotifications(): Promise<NotificationsModule | null> {
  if (Platform.OS === 'web') {
    return null;
  }

  try {
    return await import('expo-notifications');
  } catch (error) {
    console.warn('Plugin post notifications are unavailable.', error);
    return null;
  }
}

/**
 * A plugin post is never a reason to prompt for OS notification permission.
 * The in-app channel row is the durable deliverable; the tray alert only rides
 * along when the user already granted notifications and quiet hours are off.
 */
export async function presentPluginPostNotification(input: {
  pluginId: string;
  channelId: string;
  conversationId: number;
  title: string;
  body: string;
  /** Plugin-home deep link; falls back to the channel when absent. */
  url: string | null;
  quietHours?: QuietHours;
  now?: number;
}): Promise<boolean> {
  if (isInQuietHours(input.now ?? Date.now(), input.quietHours)) {
    return false;
  }

  const Notifications = await getNotifications();
  if (!Notifications) {
    return false;
  }

  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== Notifications.PermissionStatus.GRANTED) {
      return false;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(
        PLUGIN_POST_NOTIFICATION_CHANNEL_ID,
        {
          name: 'Plugin posts',
          description: 'Updates that installed plugins post into their channels.',
          importance: Notifications.AndroidImportance.DEFAULT,
        }
      );
    }

    await Notifications.scheduleNotificationAsync({
      identifier: `plugin-post-${input.pluginId}-${Date.now()}`,
      content: {
        title: input.title,
        body: input.body,
        sound: 'default',
        data: {
          kind: 'plugin-post',
          pluginId: input.pluginId,
          channelId: input.channelId,
          conversationId: input.conversationId,
          url: input.url ?? `/channels/${encodeURIComponent(input.channelId)}`,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: Date.now() + 1,
        channelId: PLUGIN_POST_NOTIFICATION_CHANNEL_ID,
      },
    });
    return true;
  } catch (error) {
    console.warn('Could not present a plugin post notification.', error);
    return false;
  }
}
