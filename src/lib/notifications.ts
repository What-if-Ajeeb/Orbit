import { Platform } from 'react-native';

import type { CalendarEvent } from '@/engine/calendar/calendar';
import type { Task } from '@/engine/tasks/tasks';

export const REMINDER_CHANNEL_ID = 'reminders';
/** High importance: only for work that waits on the person. */
export const NEEDS_INPUT_CHANNEL_ID = 'orbit-needs-input';
/** Default importance: results (done / could not finish). */
export const TASK_UPDATES_CHANNEL_ID = 'orbit-task-updates';

type NotificationsModule = typeof import('expo-notifications');

let handlerConfigured = false;

async function getNotifications(): Promise<NotificationsModule | null> {
  if (Platform.OS === 'web') {
    return null;
  }

  try {
    return await import('expo-notifications');
  } catch (error) {
    console.warn('Notifications are unavailable on this device.', error);
    return null;
  }
}

async function ensureChannel(Notifications: NotificationsModule): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  // On Android the channel's sound is resolved by expo-notifications. Passing
  // `sound: 'default'` makes it look for a custom sound file literally named
  // "default" and log a warning, so omit it to keep the system default sound.
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Reminders',
    description: 'Reminders for tasks and calendar events in Orbit.',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 120, 200],
    lightColor: '#D97757',
  });

  // The person must decide something: keep this channel loud, and let the
  // system's own DND / channel settings handle quiet hours.
  await Notifications.setNotificationChannelAsync(NEEDS_INPUT_CHANNEL_ID, {
    name: 'Needs your input',
    description: 'Approvals and questions that wait for you.',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 120, 200],
    lightColor: '#D97757',
  });

  await Notifications.setNotificationChannelAsync(TASK_UPDATES_CHANNEL_ID, {
    name: 'Task updates',
    description: 'Finished work and tasks that could not finish.',
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: '#D97757',
  });
}

/** Registers the foreground handler and the Android channel. Safe to call repeatedly. */
export async function configureNotifications(): Promise<void> {
  const Notifications = await getNotifications();

  if (!Notifications) {
    return;
  }

  if (!handlerConfigured) {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    handlerConfigured = true;
  }

  try {
    await ensureChannel(Notifications);
  } catch (error) {
    console.warn('Could not create the reminder notification channel.', error);
  }
}

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined';
export type ExactAlarmPermissionState = NotificationPermissionState;

/** Checks Android 12+ exact-alarm access without changing any user setting. */
export async function getExactAlarmPermission(): Promise<ExactAlarmPermissionState> {
  if (Platform.OS !== 'android') return 'granted';

  const Notifications = await getNotifications();
  if (!Notifications) return 'denied';

  try {
    const permission = await Notifications.getExactAlarmPermissionsAsync();
    if (permission.granted) return 'granted';
    return permission.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

/** Opens Android settings only when the user explicitly asks for exact alarms. */
export async function requestExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;

  const Notifications = await getNotifications();
  if (!Notifications) return false;

  try {
    const result = await Notifications.requestExactAlarmPermissionsAsync();
    return result.granted;
  } catch (error) {
    console.warn('Could not request exact alarm permission.', error);
    return false;
  }
}

export async function getNotificationPermission(): Promise<NotificationPermissionState> {
  const Notifications = await getNotifications();

  if (!Notifications) {
    return 'denied';
  }

  try {
    const settings = await Notifications.getPermissionsAsync();

    if (settings.granted) {
      return 'granted';
    }

    return settings.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'undetermined';
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  const Notifications = await getNotifications();

  if (!Notifications) {
    return false;
  }

  try {
    await ensureChannel(Notifications);
    const current = await Notifications.getPermissionsAsync();

    if (current.granted) {
      return true;
    }

    if (!current.canAskAgain) {
      return false;
    }

    const requested = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: false, allowSound: true },
    });

    return requested.granted;
  } catch (error) {
    console.warn('Could not request notification permission.', error);
    return false;
  }
}

/**
 * Schedules a local notification for a task. Uses `remind_at` when present,
 * otherwise `due_at`. Returns the OS notification id, or null when there is
 * nothing to schedule.
 */
export async function scheduleTaskReminder(task: Task): Promise<string | null> {
  if (task.status !== 'open') {
    return null;
  }

  const at = task.remindAt ?? task.dueAt;

  if (!at || at <= Date.now() + 30_000) {
    return null;
  }

  const Notifications = await getNotifications();

  if (!Notifications) {
    return null;
  }

  try {
    await ensureChannel(Notifications);

    const permission = await Notifications.getPermissionsAsync();

    if (!permission.granted) {
      return null;
    }

    // SCHEDULE_EXACT_ALARM is declared, but Android 14+ denies it by default.
    // Check the live state and fall back to best-effort delivery instead of
    // pretending a reminder is exact when the OS will not allow it.
    const exactAlarm = await getExactAlarmPermission();
    const delivery = exactAlarm === 'granted' ? 'alarmClock' : 'bestEffort';

    return await Notifications.scheduleNotificationAsync({
      content: {
        title: task.title,
        body: task.notes?.trim() || 'Orbit reminder',
        sound: 'default',
        data: { taskId: task.id, url: '/tasks' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(at),
        channelId: REMINDER_CHANNEL_ID,
        delivery,
      },
    });
  } catch (error) {
    console.warn('Could not schedule the task reminder.', error);
    return null;
  }
}

/**
 * Signals that agent work reached review without prompting for permission.
 * The notification is only a nudge: the task stays in `needs_review` until the
 * user opens it and marks it complete.
 */
export async function notifyTaskReadyForReview(task: {
  id: string;
  title: string;
}): Promise<boolean> {
  const Notifications = await getNotifications();

  if (!Notifications) {
    return false;
  }

  try {
    const permission = await Notifications.getPermissionsAsync();

    if (!permission.granted) {
      return false;
    }

    await ensureChannel(Notifications);
    await Notifications.scheduleNotificationAsync({
      // One slot per task: a later update replaces the older notification.
      identifier: `orbit-task-${task.id}`,
      content: {
        title: 'Ready for review',
        body: task.title,
        sound: 'default',
        data: {
          taskId: task.id,
          url: `/task/${encodeURIComponent(task.id)}`,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: Date.now() + 1,
        channelId: TASK_UPDATES_CHANNEL_ID,
      },
    });

    return true;
  } catch (error) {
    console.warn('Could not send the review notification.', error);
    return false;
  }
}

/** Schedules a local notification for a calendar event reminder. */
export async function scheduleCalendarReminder(
  event: Pick<CalendarEvent, 'id' | 'title' | 'notes' | 'location'>,
  remindAt: number
): Promise<string | null> {
  if (!Number.isFinite(remindAt) || remindAt <= Date.now() + 30_000) {
    return null;
  }

  const Notifications = await getNotifications();

  if (!Notifications) {
    return null;
  }

  try {
    await ensureChannel(Notifications);

    const permission = await Notifications.getPermissionsAsync();

    if (!permission.granted) {
      return null;
    }

    const exactAlarm = await getExactAlarmPermission();
    const delivery = exactAlarm === 'granted' ? 'alarmClock' : 'bestEffort';
    const body = (
      event.notes?.trim() ||
      event.location?.trim() ||
      'Orbit Calendar event'
    ).slice(0, 240);

    return await Notifications.scheduleNotificationAsync({
      content: {
        title: event.title,
        body,
        sound: 'default',
        data: { calendarEventId: event.id, url: '/' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(remindAt),
        channelId: REMINDER_CHANNEL_ID,
        delivery,
      },
    });
  } catch (error) {
    console.warn('Could not schedule the calendar reminder.', error);
    return null;
  }
}

export async function cancelCalendarReminder(
  notificationId: string | null
): Promise<void> {
  if (!notificationId) {
    return;
  }

  const Notifications = await getNotifications();

  if (!Notifications) {
    return;
  }

  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch (error) {
    console.warn('Could not cancel the calendar reminder.', error);
  }
}

/** Identifiers currently registered with the OS, used to rebuild lost schedules. */
export async function getScheduledReminderIds(): Promise<Set<string>> {
  const Notifications = await getNotifications();

  if (!Notifications) {
    return new Set();
  }

  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return new Set(scheduled.map((entry) => entry.identifier));
  } catch (error) {
    console.warn('Could not read scheduled reminders.', error);
    return new Set();
  }
}

export async function cancelTaskReminder(notificationId: string | null): Promise<void> {
  if (!notificationId) {
    return;
  }

  const Notifications = await getNotifications();

  if (!Notifications) {
    return;
  }

  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch (error) {
    console.warn('Could not cancel the scheduled reminder.', error);
  }
}

export async function sendTestReminder(): Promise<boolean> {
  const Notifications = await getNotifications();

  if (!Notifications) {
    return false;
  }

  const granted = await requestNotificationPermission();

  if (!granted) {
    return false;
  }

  try {
    await ensureChannel(Notifications);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Orbit is ready',
        body: 'This is what your reminders will look like.',
        sound: 'default',
        data: { url: '/tasks' },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: 3,
        channelId: REMINDER_CHANNEL_ID,
      },
    });
    return true;
  } catch (error) {
    console.warn('Could not send the test reminder.', error);
    return false;
  }
}
