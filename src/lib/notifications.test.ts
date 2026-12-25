import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  configureNotifications,
  NEEDS_INPUT_CHANNEL_ID,
  notifyTaskReadyForReview,
  REMINDER_CHANNEL_ID,
  requestNotificationPermission,
  scheduleTaskReminder,
  sendTestReminder,
  TASK_UPDATES_CHANNEL_ID,
} from '@/lib/notifications';

const platform = vi.hoisted(() => ({ OS: 'android' as 'android' | 'ios' | 'web' }));

type ChannelOptions = Record<string, unknown>;
type ScheduledTrigger = {
  type: string;
  date?: number;
  channelId?: string;
  delivery?: string;
  seconds?: number;
  hour?: number;
  minute?: number;
};
type ScheduledRequest = {
  identifier?: string;
  content: Record<string, unknown>;
  trigger: ScheduledTrigger | null;
};

const mocks = vi.hoisted(() => {
  const Permissions = {
    granted: { granted: true, status: 'granted', canAskAgain: true },
    undetermined: { granted: false, status: 'undetermined', canAskAgain: true },
    denied: { granted: false, status: 'denied', canAskAgain: false },
  };
  return {
    Permissions,
    setNotificationHandler: vi.fn(),
    setNotificationChannelAsync: vi.fn(async (_id: string, _options: ChannelOptions) => null),
    getPermissionsAsync: vi.fn(async () => Permissions.granted),
    requestPermissionsAsync: vi.fn(async () => Permissions.granted),
    scheduleNotificationAsync: vi.fn(async (_request: ScheduledRequest) => 'notification-1'),
    cancelScheduledNotificationAsync: vi.fn(async () => undefined),
    getExactAlarmPermissionsAsync: vi.fn(async () => ({ granted: true, canAskAgain: true })),
    requestExactAlarmPermissionsAsync: vi.fn(async () => ({ granted: true })),
    getAllScheduledNotificationsAsync: vi.fn(async () => [] as { identifier: string }[]),
  };
});

vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  SchedulableTriggerInputTypes: { DATE: 'date', TIME_INTERVAL: 'timeInterval', DAILY: 'daily' },
  setNotificationHandler: mocks.setNotificationHandler,
  setNotificationChannelAsync: mocks.setNotificationChannelAsync,
  getPermissionsAsync: mocks.getPermissionsAsync,
  requestPermissionsAsync: mocks.requestPermissionsAsync,
  scheduleNotificationAsync: mocks.scheduleNotificationAsync,
  cancelScheduledNotificationAsync: mocks.cancelScheduledNotificationAsync,
  getExactAlarmPermissionsAsync: mocks.getExactAlarmPermissionsAsync,
  requestExactAlarmPermissionsAsync: mocks.requestExactAlarmPermissionsAsync,
  getAllScheduledNotificationsAsync: mocks.getAllScheduledNotificationsAsync,
}));

describe('local notifications', () => {
  beforeEach(() => {
    platform.OS = 'android';
    vi.clearAllMocks();
    mocks.getPermissionsAsync.mockResolvedValue(mocks.Permissions.granted);
    mocks.requestPermissionsAsync.mockResolvedValue(mocks.Permissions.granted);
    mocks.getExactAlarmPermissionsAsync.mockResolvedValue({ granted: true, canAskAgain: true });
  });

  it('creates Android channels with the system default sound and no custom sound key', async () => {
    await configureNotifications();

    const channels = mocks.setNotificationChannelAsync.mock.calls;
    expect(channels.map(([id]) => id)).toEqual([
      REMINDER_CHANNEL_ID,
      NEEDS_INPUT_CHANNEL_ID,
      TASK_UPDATES_CHANNEL_ID,
    ]);

    for (const [, options] of channels) {
      expect(options).not.toHaveProperty('sound');
    }

    expect(channels[0]?.[1]).toMatchObject({
      name: 'Reminders',
      importance: 4,
      lightColor: '#D97757',
    });
    expect(mocks.setNotificationHandler).toHaveBeenCalledTimes(1);
  });

  it('does not create Android channels on iOS', async () => {
    platform.OS = 'ios';
    await configureNotifications();

    expect(mocks.setNotificationChannelAsync).not.toHaveBeenCalled();
  });

  it('requests permission only when it can still be asked and schedules the test reminder', async () => {
    mocks.getPermissionsAsync.mockResolvedValueOnce(mocks.Permissions.undetermined);

    await expect(sendTestReminder()).resolves.toBe(true);

    expect(mocks.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Orbit is ready',
          sound: 'default',
        }),
        trigger: expect.objectContaining({
          type: 'timeInterval',
          seconds: 3,
          channelId: REMINDER_CHANNEL_ID,
        }),
      })
    );
  });

  it('returns false without scheduling a test when permission is denied', async () => {
    mocks.getPermissionsAsync.mockResolvedValue(mocks.Permissions.denied);

    await expect(requestNotificationPermission()).resolves.toBe(false);
    await expect(sendTestReminder()).resolves.toBe(false);

    expect(mocks.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mocks.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('routes review-ready task notifications through the task updates channel', async () => {
    const before = Date.now();
    await expect(
      notifyTaskReadyForReview({ id: 'task 1', title: 'Review report' })
    ).resolves.toBe(true);

    expect(mocks.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        identifier: 'orbit-task-task 1',
        content: expect.objectContaining({
          title: 'Ready for review',
          body: 'Review report',
          sound: 'default',
          data: { taskId: 'task 1', url: '/task/task%201' },
        }),
        trigger: expect.objectContaining({
          type: 'date',
          channelId: TASK_UPDATES_CHANNEL_ID,
          date: expect.any(Number),
        }),
      })
    );

    const trigger = mocks.scheduleNotificationAsync.mock.calls.at(-1)?.[0].trigger;
    expect(trigger?.date).toBeGreaterThanOrEqual(before + 1);
    expect(trigger?.date).toBeLessThan(before + 1000);
  });

  it('does not notify about review-ready tasks without permission', async () => {
    mocks.getPermissionsAsync.mockResolvedValue(mocks.Permissions.denied);

    await expect(
      notifyTaskReadyForReview({ id: 'task-1', title: 'Review report' })
    ).resolves.toBe(false);

    expect(mocks.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('uses exact alarm delivery when allowed and best effort when Android denies it', async () => {
    const due = Date.now() + 60_000;
    const task = {
      id: 'task-1',
      title: 'Send invoice',
      status: 'open',
      dueAt: due,
      remindAt: null,
      notes: 'Include the latest hours',
    };

    await expect(scheduleTaskReminder(task as never)).resolves.toBe('notification-1');

    expect(mocks.scheduleNotificationAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          title: 'Send invoice',
          body: 'Include the latest hours',
          sound: 'default',
        }),
        trigger: expect.objectContaining({
          type: 'date',
          channelId: REMINDER_CHANNEL_ID,
          delivery: 'alarmClock',
        }),
      })
    );

    mocks.getExactAlarmPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });

    await expect(scheduleTaskReminder(task as never)).resolves.toBe('notification-1');

    expect(mocks.scheduleNotificationAsync).toHaveBeenLastCalledWith(
      expect.objectContaining({
        trigger: expect.objectContaining({
          channelId: REMINDER_CHANNEL_ID,
          delivery: 'bestEffort',
        }),
      })
    );
  });
});
