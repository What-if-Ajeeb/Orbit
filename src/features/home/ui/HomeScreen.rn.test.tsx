/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';

import HomeScreen from './HomeScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);

// A name long enough to clip a single-line greeting.
const LONG_NAME = 'Girishwarrao Venkata Subramanian';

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
  const ReactModule = require('react');
  const { Text, View } = require('react-native');

  return {
    AccountSheet: () => null,
    AppTopBar: ({ context }: { context?: { title: string } }) =>
      ReactModule.createElement(
        View,
        null,
        ReactModule.createElement(
          Text,
          { style: { fontFamily: 'Inter_400Regular' } },
          context?.title ?? 'Orbit'
        )
      ),
    appTopBarHeight: () => 76,
    useBottomContentInset: () => 0,
  };
});

jest.mock('@/features/tasks', () => {
  const ReactModule = require('react');
  const { Text, View } = require('react-native');

  return {
    TaskGroupSection: ({ group }: { group: { title: string; count: number } }) =>
      ReactModule.createElement(
        View,
        null,
        ReactModule.createElement(
          Text,
          { style: { fontFamily: 'Inter_400Regular' } },
          `${group.title} ${group.count}`
        )
      ),
    TaskItem: ({ task }: { task: { title: string } }) =>
      ReactModule.createElement(Text, { style: { fontFamily: 'Inter_400Regular' } }, task.title),
  };
});

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: { id: 1, name: 'Girishwarrao Venkata Subramanian', email: 'g@example.com' } }),
}));

jest.mock('@/features/plugins', () => ({
  usePluginSnapshot: () => ({ stats: { errors: 0, updates: 0 }, widgets: [] }),
}));

jest.mock('@/shared/shell/sidebar-context', () => ({
  useSidebar: () => ({ open: jest.fn() }),
}));

jest.mock('@/shared/theme/context', () => {
  const { darkColors, darkGlass } = require('@/shared/theme/theme');
  const theme = { colors: darkColors, glass: darkGlass, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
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
  loadMonitorSettings: async () => ({ enabled: false }),
  saveMonitorSettings: jest.fn(async () => undefined),
}));

jest.mock('@/engine/plugins/builtins', () => ({ DIAGNOSTICS_PLUGIN_ID: 'orbit.diagnostics' }));

jest.mock('@/engine/tasks/tasks', () => ({
  listTasks: async () => [],
  createTask: jest.fn(),
  completeTask: jest.fn(),
  reopenTask: jest.fn(),
  getTaskStats: async () => ({ openCount: 0, dueToday: 0, doneCount: 0 }),
}));

jest.mock('@/engine/agent-runtime/task-manager', () => ({
  listAgentTasks: async () => [],
  listAgentTaskAttemptTaskIds: async () => new Set(),
}));

jest.mock('@/shared/ui/FormError', () => ({ FormError: () => null }));
jest.mock('@/shared/ui/GlassBackdrop', () => ({ GlassBackdrop: () => null }));
jest.mock('@/shared/ui/Skeleton', () => ({ Skeleton: () => null }));
jest.mock('@/shared/ui/Brand', () => ({ Brand: () => null }));

type JsonNode =
  | string
  | { type: string; props?: Record<string, unknown>; children?: JsonNode[] }
  | null
  | JsonNode[];

function flattenStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (accumulator, entry) => ({ ...accumulator, ...flattenStyle(entry) }),
      {}
    );
  }

  return style && typeof style === 'object' ? (style as Record<string, unknown>) : {};
}

describe('Home screen typography and layout', () => {
  it('renders every Text/TextInput with an explicit font family', async () => {
    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByText('Nothing needs you right now')).toBeTruthy());

    const offenders: string[] = [];

    const walk = (node: JsonNode): void => {
      if (!node) return;

      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }

      if (typeof node !== 'object') return;

      if (node.type === 'Text' || node.type === 'TextInput') {
        const style = flattenStyle(node.props?.style);

        if (!style.fontFamily) {
          offenders.push(`${node.type}: ${JSON.stringify(node.children)}`);
        }
      }

      (node.children ?? []).forEach(walk);
    };

    walk(view.toJSON() as JsonNode);

    expect(offenders).toEqual([]);
  });

  it('never clips a long greeting name', async () => {
    const view = await render(<HomeScreen />);

    const greeting = await waitFor(() => view.getByText(new RegExp(LONG_NAME.split(' ')[0])));

    expect(greeting.props.numberOfLines).toBe(2);
    expect(greeting.props.adjustsFontSizeToFit).toBe(true);
    expect(greeting.props.minimumFontScale).toBeLessThanOrEqual(0.7);
  });

  it('shows one calm empty block and no View all when both lists are empty', async () => {
    const view = await render(<HomeScreen />);

    await waitFor(() => expect(view.getByText('Nothing needs you right now')).toBeTruthy());

    expect(view.queryByLabelText('View all tasks')).toBeNull();
  });
});
