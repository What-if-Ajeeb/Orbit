import { Platform } from 'react-native';

import type { QuietHours } from '@/engine/monitoring/types';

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

function clockMinutes(value: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : -1;
}

/** Local-clock quiet window check, including windows that cross midnight. */
export function isInQuietHours(now: number, quietHours?: QuietHours): boolean {
  if (!quietHours?.enabled) return false;

  const start = clockMinutes(quietHours.start);
  const end = clockMinutes(quietHours.end);
  if (start < 0 || end < 0 || start === end) return false;

  const date = new Date(now);
  const current = date.getHours() * 60 + date.getMinutes();
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}

/**
 * Quiet hours suppress delivery, so a brief notification that would fire inside
 * the quiet window moves to the end of that window instead. The brief itself is
 * still generated at the chosen time.
 */
export function briefNotificationTime(
  briefTime: string,
  quietHours?: QuietHours
): string {
  if (!quietHours?.enabled) return briefTime;

  const start = clockMinutes(quietHours.start);
  const end = clockMinutes(quietHours.end);
  const target = clockMinutes(briefTime);
  if (start < 0 || end < 0 || target < 0 || start === end) return briefTime;

  const inQuietWindow =
    start < end ? target >= start && target < end : target >= start || target < end;
  return inQuietWindow ? quietHours.end : briefTime;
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
export async function scheduleDailyBriefNotification(
  briefTime: string,
  quietHours?: QuietHours
): Promise<boolean> {
  const Notifications = await getNotifications();
  if (!Notifications || !(await hasPermission(Notifications))) return false;

  const notificationTime = briefNotificationTime(briefTime, quietHours);
  const match = /^(\d{1,2}):(\d{2})$/.exec(notificationTime.trim());
  if (!match) return false;

  try {
    await ensureChannel(Notifications);
    await Notifications.scheduleNotificationAsync(
      {
        identifier: MONITOR_BRIEF_NOTIFICATION_ID,
        content: {
          title: 'Orbit morning brief',
          body: 'Open Orbit to see what needs your attention.',
          sound: 'default',
          data: { kind: 'monitor-brief', url: '/tasks?tab=pulse' },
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
          sound: 'default',
          data: {
            kind: 'monitor-alert',
            fingerprint: input.fingerprint,
            url: '/tasks?tab=pulse',
          },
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
