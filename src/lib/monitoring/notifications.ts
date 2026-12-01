import { Platform } from 'react-native';

export const MONITOR_NOTIFICATION_CHANNEL_ID = 'orbit-monitor';
export const MONITOR_BRIEF_NOTIFICATION_ID = 'orbit-monitor-brief';

type NotificationsModule = typeof import('expo-notifications');

async function getNotifications(): Promise<NotificationsModule | null> {
  if (Platform.OS === 'web') return null;
  try {
    return await import('expo-notifications');
  } catch (error) {
    console.warn('Monitoring notifications are unavailable.', error);
    return null;
  }
}

/** Local clock check only; no notification is shown unless monitoring is on. */
export function isBriefDueAt(now: number, briefTime: string): boolean {
  const match = /^(\d{1,2}):(\d{2})$/.exec(briefTime.trim());
  if (!match) return false;

  const date = new Date(now);
  const current = date.getHours() * 60 + date.getMinutes();
  const target = Number(match[1]) * 60 + Number(match[2]);
  return current >= target;
}

async function hasPermission(Notifications: NotificationsModule): Promise<boolean> {
  const { status } = await Notifications.getPermissionsAsync();
  return status === Notifications.PermissionStatus.GRANTED;
}

/** Call only after the user explicitly enables monitoring. */
export async function requestMonitorNotificationPermission(): Promise<boolean> {
  const Notifications = await getNotifications();
  if (!Notifications) return false;

  try {
    const { status } = await Notifications.requestPermissionsAsync();
    return status === Notifications.PermissionStatus.GRANTED;
  } catch (error) {
    console.warn('Could not enable monitoring notifications.', error);
    return false;
  }
}

async function ensureChannel(Notifications: NotificationsModule): Promise<void> {
  if (Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync(MONITOR_NOTIFICATION_CHANNEL_ID, {
    name: 'Orbit monitoring',
    description: 'Daily briefs and local follow-up alerts from Orbit.',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/** Replaces yesterday's scheduled brief with one trigger at the chosen local time. */
export async function scheduleDailyBriefNotification(briefTime: string): Promise<boolean> {
  const Notifications = await getNotifications();
  if (!Notifications || !(await hasPermission(Notifications))) return false;

  const match = /^(\d{1,2}):(\d{2})$/.exec(briefTime.trim());
  if (!match) return false;

  try {
    await ensureChannel(Notifications);
    await Notifications.scheduleNotificationAsync(
      {
        identifier: MONITOR_BRIEF_NOTIFICATION_ID,
        content: {
          title: 'Orbit morning brief',
          body: 'Open Orbit to see what needs your attention.',
          data: { kind: 'monitor-brief' },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: Number(match[1]),
          minute: Number(match[2]),
          channelId: MONITOR_NOTIFICATION_CHANNEL_ID,
        },
      }
    );
    return true;
  } catch (error) {
    console.warn('Could not schedule the Orbit brief notification.', error);
    return false;
  }
}

export async function cancelDailyBriefNotification(): Promise<void> {
  const Notifications = await getNotifications();
  if (!Notifications) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(MONITOR_BRIEF_NOTIFICATION_ID);
  } catch (error) {
    console.warn('Could not cancel the Orbit brief notification.', error);
  }
}

export async function presentMonitorAlert(input: {
  fingerprint: string;
  title: string;
  body: string;
}): Promise<boolean> {
  const Notifications = await getNotifications();
  if (!Notifications || !(await hasPermission(Notifications))) return false;

  try {
    await ensureChannel(Notifications);
    await Notifications.scheduleNotificationAsync(
      {
        identifier: `monitor-${input.fingerprint}`,
        content: {
          title: input.title,
          body: input.body,
          data: { kind: 'monitor-alert', fingerprint: input.fingerprint },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: Date.now() + 1,
          channelId: MONITOR_NOTIFICATION_CHANNEL_ID,
        },
      }
    );
    return true;
  } catch (error) {
    console.warn('Could not present an Orbit monitoring alert.', error);
    return false;
  }
}
