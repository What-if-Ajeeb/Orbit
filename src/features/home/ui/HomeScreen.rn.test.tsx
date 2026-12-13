/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { PixelRatio } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import type { AgentTask } from '@/engine/agent-runtime/types';
import type { Task } from '@/engine/tasks/tasks';
import { findTextWithoutFontFamily, flattenStyle } from '@/testing/typography-walk';

import HomeScreen from './HomeScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);

// A name long enough to clip a single-line greeting.
const LONG_NAME = 'Girishwarrao Venkata Subramanian';

const mockListAgentTasks = jest.fn();
const mockListAgentTaskAttemptTaskIds = jest.fn(async () => new Set<string>());
const mockListTasks = jest.fn();
const mockUpdateAgentTaskStatus = jest.fn(async () => undefined);
let mockLightMode = false;
let mockMonitoringEnabled = true;

function agentTask(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    id: 'agent-1',
    userId: 1,
    conversationId: 42,
    projectId: '',
    parentTaskId: null,
    subagentId: null,
    kind: 'workflow',
    title: 'Draft Q3 report',
    status: 'needs_review',
    phase: 'verify',
    input: {},
    result: { reply: 'The Q3 report is drafted. It covers revenue, churn and pipeline.' },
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
    ...overrides,
  };
}

function personalTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 7,
    userId: 1,
    title: 'Pay rent',
    notes: '',
    status: 'open',
    priority: 'normal',
    dueAt: null,
    remindAt: null,
    notificationId: null,
    completedAt: null,
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    require('react').useEffect(callback, []);
  },
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn() }),
}));

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({}) }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/features/navigation', () => {
  const topBar = jest.requireActual('@/features/navigation/ui/AppTopBar');

  return {
    AccountSheet: () => null,
    AppTopBar: topBar.AppTopBar,
    appTopBarHeight: topBar.appTopBarHeight,
    useBottomContentInset: () => 0,
  };
});

jest.mock('@/features/tasks', () => ({
  TaskGroupSection: jest.requireActual('@/features/tasks/ui/TaskGroupSection').TaskGroupSection,
  TaskItem: jest.requireActual('@/features/tasks/ui/TaskItem').TaskItem,
}));

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({
    user: { id: 1, name: 'girishwarrao venkata subramanian', email: 'g@example.com' },
  }),
}));

jest.mock('@/features/plugins', () => ({
  usePluginSnapshot: () => ({ stats: { errors: 0, updates: 0 }, widgets: [] }),
}));

jest.mock('@/shared/shell/sidebar-context', () => ({
  useSidebar: () => ({ open: jest.fn() }),
}));

jest.mock('@/shared/theme/context', () => {
  const theme = () => {
    const values = require('@/shared/theme/theme');
    const light = mockLightMode;

    return {
      colors: light ? values.lightColors : values.darkColors,
      glass: light ? values.lightGlass : values.darkGlass,
      isLight: light,
    };
  };

  return {
    useAppTheme: () => theme(),
    useStyles: (factory: (value: ReturnType<typeof theme>) => unknown) => factory(theme()),
  };
});

jest.mock('@/shared/hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));

jest.mock('@/shared/utils/layout-animation', () => ({ animateNextLayout: jest.fn() }));
jest.mock('@/platform/haptics/haptics', () => ({ haptic: jest.fn() }));

jest.mock('@/engine/ai/settings', () => ({
  isAiConfigured: () => true,
  loadAiSettings: async () => ({}),
}));

jest.mock('@/engine/monitoring/settings', () => ({
  loadMonitorSettings: async () => ({ enabled: mockMonitoringEnabled }),
  saveMonitorSettings: jest.fn(async () => undefined),
}));

jest.mock('@/engine/plugins/builtins', () => ({ DIAGNOSTICS_PLUGIN_ID: 'orbit.diagnostics' }));

jest.mock('@/engine/tasks/tasks', () => ({
  listTasks: (...args: unknown[]) => mockListTasks(...args),
  createTask: jest.fn(),
  completeTask: jest.fn(async () => undefined),
  reopenTask: jest.fn(async () => undefined),
  getTaskStats: async () => ({ openCount: 0, dueToday: 0, doneCount: 0 }),
}));

jest.mock('@/engine/agent-runtime/task-manager', () => ({
  listAgentTasks: (...args: unknown[]) => mockListAgentTasks(...args),
  listAgentTaskAttemptTaskIds: (...args: unknown[]) =>
    mockListAgentTaskAttemptTaskIds(...args),
  updateAgentTaskStatus: (...args: unknown[]) => mockUpdateAgentTaskStatus(...args),
}));

jest.mock('@/shared/ui/FormError', () => ({ FormError: () => null }));
jest.mock('@/shared/ui/GlassBackdrop', () => ({ GlassBackdrop: () => null }));
jest.mock('@/shared/ui/Skeleton', () => ({ Skeleton: () => null }));
jest.mock('@/shared/ui/Brand', () => ({ Brand: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  mockLightMode = false;
  mockMonitoringEnabled = true;
  mockListAgentTasks.mockResolvedValue([agentTask()]);
  mockListTasks.mockResolvedValue([personalTask()]);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Home screen typography and layout', () => {
  it.each([false, true])(
    'renders every Text/TextInput with an explicit font family (light mode: %s)',
    async (light) => {
      mockLightMode = light;

      const view = await render(<HomeScreen />);

      await waitFor(() => expect(view.getByText('Draft Q3 report')).toBeTruthy());
      expect(view.getByText('Pay rent')).toBeTruthy();
      expect(findTextWithoutFontFamily(view.toJSON())).toEqual([]);
    }
  );

  it.each([1.0, 1.3, 2.0])('never clips a long greeting name at font scale %s', async (scale) => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(scale);

    const view = await render(<HomeScreen />);
    const greeting = await waitFor(() =>
      view.getByText(new RegExp(`^Good (morning|afternoon|evening), ${LONG_NAME.split(' ')[0]}$`))
    );
    expect(view.getByText('G')).toBeTruthy();
    const style = flattenStyle(greeting.props.style);
    const fontSize = Number(style.fontSize);
    const lineHeight = Number(style.lineHeight);

    expect(greeting.props.numberOfLines).toBe(2);
    expect(greeting.props.adjustsFontSizeToFit).toBe(true);
    expect(greeting.props.minimumFontScale).toBeLessThanOrEqual(0.7);
    expect(style.height).toBeUndefined();
    expect(style.maxHeight).toBeUndefined();
    // React Native scales both values by font scale; the ratio must stay >= 1.2.
    expect(lineHeight * scale).toBeGreaterThanOrEqual(fontSize * scale * 1.2);

    const subStyle = flattenStyle(view.getByText(/Master Agent/).props.style);
    expect(Number(subStyle.marginTop)).toBeGreaterThanOrEqual(8);
  });

  it.each([
    [[agentTask({ id: 'a', status: 'awaiting_approval' })], '1 need you'],
    [[agentTask({ id: 'b', status: 'needs_review' })], '1 ready to review'],
    [[agentTask({ id: 'c', status: 'running' })], 'Working on it'],
  ])('uses priority wording in the top bar pill', async (tasks, expected) => {
    mockListAgentTasks.mockResolvedValue(tasks);

    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByText(expected)).toBeTruthy());
  });

  it('shows only the logo when there is no agent state', async () => {
    mockListAgentTasks.mockResolvedValue([]);

    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByLabelText('Orbit home')).toBeTruthy());
    expect(view.queryByText('Orbit - Ready')).toBeNull();
  });

  it('resolves a reviewed task from its 44dp checkbox and undoes it', async () => {
    const view = await render(<HomeScreen />);
    const checkbox = await waitFor(() =>
      view.getByLabelText('Mark Draft Q3 report resolved')
    );

    expect(flattenStyle(checkbox.props.style)).toMatchObject({ width: 44, height: 44 });

    await act(async () => {
      fireEvent.press(checkbox);
    });

    await waitFor(() =>
      expect(mockUpdateAgentTaskStatus).toHaveBeenCalledWith(
        {},
        'agent-1',
        'completed',
        expect.objectContaining({ phase: 'done' })
      )
    );
    await waitFor(() => expect(view.getByText('Task resolved')).toBeTruthy());

    await act(async () => {
      fireEvent.press(view.getByLabelText('Undo resolving task'));
    });

    await waitFor(() =>
      expect(mockUpdateAgentTaskStatus).toHaveBeenCalledWith(
        {},
        'agent-1',
        'needs_review',
        expect.objectContaining({ phase: 'verify' })
      )
    );
  });

  it('shows one calm empty block and no section headers when both lists are empty', async () => {
    mockListAgentTasks.mockResolvedValue([]);
    mockListTasks.mockResolvedValue([]);

    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByText('You are all caught up')).toBeTruthy());
    expect(view.getByText('Ask Orbit above to add a task')).toBeTruthy();
    expect(view.queryByText('Needs you')).toBeNull();
    expect(view.queryByText('Up next')).toBeNull();
    expect(view.queryByText('Nothing needs you right now')).toBeNull();
    expect(view.queryByLabelText('View all tasks')).toBeNull();
  });

  it('hides the Up next header when only that list is empty', async () => {
    mockListAgentTasks.mockResolvedValue([agentTask()]);
    mockListTasks.mockResolvedValue([]);

    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByText('Draft Q3 report')).toBeTruthy());
    expect(view.getByText('Needs you')).toBeTruthy();
    expect(view.queryByText('Up next')).toBeNull();
  });

  it('hides the Needs you header when only that list is empty', async () => {
    mockListAgentTasks.mockResolvedValue([]);
    mockListTasks.mockResolvedValue([personalTask()]);

    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByText('Pay rent')).toBeTruthy());
    expect(view.getByText('Up next')).toBeTruthy();
    expect(view.queryByText('Needs you')).toBeNull();
  });

  it('lays out the monitoring banner with 12dp spacing and a 44dp dismiss target', async () => {
    mockMonitoringEnabled = false;

    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByTestId('monitor-banner')).toBeTruthy());
    expect(flattenStyle(view.getByTestId('monitor-banner').props.style)).toMatchObject({
      marginVertical: 12,
    });
    expect(flattenStyle(view.getByLabelText('Dismiss monitoring banner').props.style)).toMatchObject(
      { width: 44, height: 44 }
    );
    expect(view.getByText('Turn on')).toBeTruthy();
  });
});
