/* eslint-disable @typescript-eslint/no-require-imports */
import { act, renderHook, waitFor } from '@testing-library/react-native';

import type { AgentTask } from '@/engine/agent-runtime/types';

import { ACTIVITY_REFRESH_MS, useChatActivity } from './useChatActivity';
import { EMPTY_ACTIVITY } from '../topbar/activitySelector';

const mockListAgentTasks = jest.fn();
const mockListAttemptTaskIds = jest.fn();
const mockSubscribe = jest.fn(() => jest.fn());

jest.mock('@/engine/agent-runtime/task-manager', () => ({
  listAgentTasks: (...args: unknown[]) => mockListAgentTasks(...args),
  listAgentTaskAttemptTaskIds: (...args: unknown[]) => mockListAttemptTaskIds(...args),
}));

jest.mock('@/engine/permissions/index', () => ({
  permissionManager: { subscribe: () => mockSubscribe() },
}));

let mockChannels: {
  id: string;
  archivedAt: number | null;
  conversationId: number | null;
}[] = [];
jest.mock('@/features/channels', () => ({
  useChannels: () => ({ channels: mockChannels }),
}));

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: { id: 1 } }),
}));

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({}) }));

jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => unknown) => {
    require('react').useEffect(callback, [callback]);
  },
}));

function task(id: string, conversationId: number | null): AgentTask {
  return {
    id,
    userId: 1,
    conversationId,
    projectId: '',
    parentTaskId: null,
    subagentId: null,
    kind: 'workflow',
    title: id,
    status: 'running',
    phase: 'ai',
    input: {},
    result: null,
    verification: null,
    error: null,
    attempts: 1,
    maxAttempts: 3,
    priority: 0,
    idempotencyKey: null,
    leaseOwner: null,
    leaseUntil: null,
    budget: {},
    grants: [],
    createdAt: 100,
    updatedAt: 100,
    startedAt: null,
    finishedAt: null,
    nextRunAt: null,
  };
}

describe('useChatActivity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockChannels = [
      { id: 'ch_design', archivedAt: null, conversationId: 10 },
      { id: 'ch_inbox', archivedAt: null, conversationId: 11 },
      { id: 'ch_old', archivedAt: 5, conversationId: 13 },
    ];
    mockListAttemptTaskIds.mockResolvedValue(new Set());
    mockListAgentTasks.mockResolvedValue([
      task('run', 10),
      task('wait', 11),
      task('mine', 12),
    ]);
  });

  it('selects running and needs-input work outside the open conversation', async () => {
    mockListAgentTasks.mockResolvedValue([
      { ...task('run', 10) },
      { ...task('wait', 11), status: 'awaiting_approval' as const },
      task('mine', 12),
    ]);

    const { result } = await renderHook(() =>
      useChatActivity({ activeConversationId: 12 })
    );

    await waitFor(() => expect(result.current.runningElsewhere).toBe(true));

    expect(result.current.needsInputElsewhere).toBe(true);
    expect(result.current.perChannel).toEqual({
      ch_design: { needsInput: false, running: true },
      ch_inbox: { needsInput: true, running: false },
    });
  });

  it('stays empty when the only work belongs to the open conversation', async () => {
    mockListAgentTasks.mockResolvedValue([task('mine', 12)]);

    const { result } = await renderHook(() =>
      useChatActivity({ activeConversationId: 12 })
    );

    await waitFor(() => expect(mockListAgentTasks).toHaveBeenCalled());
    expect(result.current).toBe(EMPTY_ACTIVITY);
  });

  it('keeps the same object across refreshes that select the same values', async () => {
    jest.useFakeTimers();

    try {
      const { result } = await renderHook(() =>
        useChatActivity({ activeConversationId: 99 })
      );

      await act(async () => {});
      const first = result.current;
      expect(first.runningElsewhere).toBe(true);

      // Same selected work, different row order and task ids.
      mockListAgentTasks.mockResolvedValue([task('wait-copy', 11), task('run-copy', 10)]);

      await act(async () => {
        jest.advanceTimersByTime(ACTIVITY_REFRESH_MS);
      });

      expect(result.current).toBe(first);
    } finally {
      jest.useRealTimers();
    }
  });

  it('publishes a new object when the selected work changes', async () => {
    jest.useFakeTimers();

    try {
      const { result } = await renderHook(() =>
        useChatActivity({ activeConversationId: 99 })
      );

      await act(async () => {});
      const first = result.current;

      mockListAgentTasks.mockResolvedValue([task('run', 10)]);

      await act(async () => {
        jest.advanceTimersByTime(ACTIVITY_REFRESH_MS);
      });

      expect(result.current).not.toBe(first);
      expect(result.current.needsInputElsewhere).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});
