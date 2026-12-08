/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import type { AgentTask, AgentTaskStatus } from '@/engine/agent-runtime/types';
import { resetTaskWorkspaceState } from '@/engine/tasks/task-workspace';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
const mockSetParams = jest.fn((next: Record<string, string>) => {
  mockParams = { ...mockParams, ...next };
});
const mockListAgentTasks = jest.fn();
const mockListAgentTaskAttemptTaskIds = jest.fn(
  async () => new Set(['t-review', 't-approval', 't-running', 't-done'])
);
const mockListTasks = jest.fn();
const mockCreateTask = jest.fn();
const mockCompleteTask = jest.fn();
const mockReopenTask = jest.fn();
const mockDeleteTask = jest.fn();

function task(id: string, title: string, status: AgentTaskStatus, updatedAt: number): AgentTask {
  return {
    id,
    userId: 1,
    conversationId: 42,
    projectId: '',
    parentTaskId: null,
    subagentId: null,
    kind: 'turn',
    title,
    status,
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
    updatedAt,
    startedAt: null,
    finishedAt: null,
    nextRunAt: null,
  };
}

jest.mock('expo-router', () => {
  const ReactModule = require('react');

  return {
    useFocusEffect: (callback: () => void | (() => void)) => {
      ReactModule.useEffect(callback, []);
    },
    useLocalSearchParams: () => mockParams,
    useRouter: () => ({ push: mockPush, back: jest.fn(), setParams: mockSetParams }),
  };
});

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => ({}),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: Object.assign(() => ReactModule.createElement(require('react-native').View, null, null), {
      glyphMap: {},
    }),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#fff',
    surface: '#fff',
    surfaceAlt: '#f5f0ea',
    border: '#e6ded4',
    text: '#241f1b',
    textMuted: '#6f675f',
    textFaint: '#a49a90',
    accent: '#c65f2e',
    accentSoft: '#f8ece5',
    success: '#2f7a4f',
    successSoft: '#e9f4ed',
    warning: '#a86a16',
    warningSoft: '#fbf1dd',
    blue: '#3567a8',
    inverse: '#241f1b',
    onInverse: '#fff',
  };

  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: { id: 1 } }),
}));

jest.mock('@/shared/shell/sidebar-context', () => ({
  useSidebar: () => ({ open: jest.fn() }),
}));

jest.mock('@/platform/layout/tablet-layout-context', () => ({
  useTabletLayout: () => ({ layout: { isTablet: false, width: 390 } }),
}));

jest.mock('@/engine/agent-runtime/task-manager', () => ({
  listAgentTaskAttemptTaskIds: (...args: unknown[]) => mockListAgentTaskAttemptTaskIds(...args),
  listAgentTasks: (...args: unknown[]) => mockListAgentTasks(...args),
}));

jest.mock('@/engine/tasks/tasks', () => ({
  listTasks: (...args: unknown[]) => mockListTasks(...args),
  createTask: (...args: unknown[]) => mockCreateTask(...args),
  completeTask: (...args: unknown[]) => mockCompleteTask(...args),
  reopenTask: (...args: unknown[]) => mockReopenTask(...args),
  deleteTask: (...args: unknown[]) => mockDeleteTask(...args),
}));

jest.mock('@/shared/utils/dates', () => ({
  parseTaskText: (value: string) => ({ title: value, dueAt: null }),
}));

jest.mock('@/shared/ui/Brand', () => ({ Brand: () => null }));
jest.mock('@/shared/ui/EmptyState', () => ({ EmptyState: () => null }));
jest.mock('@/shared/ui/FormError', () => ({ FormError: () => null }));
jest.mock('@/shared/ui/GlassBackdrop', () => ({ GlassBackdrop: () => null }));
jest.mock('@/features/navigation/ui/SidebarButton', () => ({ SidebarButton: () => null }));
jest.mock('@/shared/ui/Skeleton', () => ({ Skeleton: () => null }));
jest.mock('@/features/tasks/ui/TaskItem', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');

  return {
    TaskItem: ({ task }: { task: { title: string } }) =>
      ReactModule.createElement(Text, null, task.title),
  };
});
jest.mock('@/features/tasks/ui/TaskDetail', () => ({ TaskDetail: () => null }));
jest.mock('@/features/tasks/ui/TaskPulse', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');

  return { TaskPulse: () => ReactModule.createElement(Text, null, 'PULSE_MOCK') };
});

const TasksScreen = require('@/features/tasks/ui/TasksTabScreen').default as () => React.ReactElement;

async function renderScreen() {
  const view = render(<TasksScreen />);

  await waitFor(() => expect(mockListAgentTasks).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });

  return view;
}

describe('task workspace screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    resetTaskWorkspaceState();
    mockListAgentTasks.mockResolvedValue([
      task('t-review', 'Draft Q3 report', 'needs_review', 400),
      task('t-approval', 'Send invoice', 'awaiting_approval', 300),
      task('t-running', 'Sync notes', 'running', 200),
      task('t-done', 'Old cleanup', 'completed', 100),
    ]);
    mockListTasks.mockResolvedValue([]);
  });

  it('renders four tab controls and grouped real agent tasks', async () => {
    const view = await renderScreen();

    expect(view.getByRole('tab', { name: 'Active' }).props.accessibilityState.selected).toBe(true);
    expect(view.getByRole('tab', { name: 'Up next' })).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Pulse' })).toBeTruthy();
    expect(view.getByRole('tab', { name: 'Resolved' })).toBeTruthy();
    expect(view.getByText('Draft Q3 report')).toBeTruthy();
    expect(view.getByText('Send invoice')).toBeTruthy();
    expect(view.getByText('Sync notes')).toBeTruthy();
    expect(view.queryByText('Old cleanup')).toBeNull();
  });

  it('moves resolved agent work into its own tab', async () => {
    const view = await renderScreen();

    expect(view.queryByText('Old cleanup')).toBeNull();

    fireEvent.press(view.getByRole('tab', { name: 'Resolved' }));

    await waitFor(() => expect(view.getByText('Old cleanup')).toBeTruthy());
    expect(view.queryByText('Draft Q3 report')).toBeNull();
  });

  it('shows the Pulse tab without task sort or search controls', async () => {
    const view = await renderScreen();

    expect(view.queryByText('PULSE_MOCK')).toBeNull();
    fireEvent.press(view.getByRole('tab', { name: 'Pulse' }));

    await waitFor(() => expect(view.getByText('PULSE_MOCK')).toBeTruthy());
    expect(view.queryByLabelText('Search tasks')).toBeNull();
  });

  it('opens Pulse directly from a brief notification link', async () => {
    mockParams = { tab: 'pulse' };

    const view = await renderScreen();

    await waitFor(() =>
      expect(view.getByRole('tab', { name: 'Pulse' }).props.accessibilityState.selected).toBe(
        true
      )
    );
    expect(view.getByText('PULSE_MOCK')).toBeTruthy();
    expect(mockSetParams).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(view.getByRole('tab', { name: 'Active' }));
    });

    await view.rerender(<TasksScreen />);

    await waitFor(() =>
      expect(view.getByRole('tab', { name: 'Active' }).props.accessibilityState.selected).toBe(
        true
      )
    );
    expect(mockSetParams).toHaveBeenCalledWith({ tab: '' });
  });

  it('opens a dedicated detail route without a floating add button on Active', async () => {
    const view = await renderScreen();

    expect(view.queryByLabelText('Add task')).toBeNull();

    fireEvent.press(view.getByLabelText('Draft Q3 report, Ready for review. Review the result before it is finalized.'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/task/[id]',
      params: { id: 't-review' },
    });
  });

  it('uses the existing inline add action on Up next instead of a floating plus', async () => {
    const view = await renderScreen();

    fireEvent.press(view.getByRole('tab', { name: 'Up next' }));

    await waitFor(() => expect(view.getByLabelText('New task')).toBeTruthy());
    expect(view.getByLabelText('Add task')).toBeTruthy();
    expect(view.queryByText('Draft Q3 report')).toBeNull();
  });
});
