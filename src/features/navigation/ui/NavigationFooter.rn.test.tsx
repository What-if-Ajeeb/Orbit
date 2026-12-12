/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { render } from '@testing-library/react-native';

import { NavigationFooterProvider } from '@/features/navigation/state/navigation-footer';

import { NavigationFooter } from '@/features/navigation/ui/NavigationFooter';

let mockPathname = '/tasks';
let mockSearchParams: Record<string, string> = {};
const mockLayout = { showBottomNav: true, keyboardVisible: false };
const mockNavigate = jest.fn();

const mockSlots = [
  {
    index: 0,
    requestedId: 'chat',
    available: true,
    destination: {
      id: 'chat',
      label: 'Chat',
      icon: 'chatbubbles-outline',
      href: '/chat',
      description: 'Agent conversations',
      source: 'builtin' as const,
    },
  },
  {
    index: 1,
    requestedId: 'tasks',
    available: true,
    destination: {
      id: 'tasks',
      label: 'Tasks',
      icon: 'checkbox-outline',
      href: '/tasks',
      description: 'Your task list',
      source: 'builtin' as const,
    },
  },
  {
    index: 2,
    requestedId: 'make',
    available: true,
    destination: {
      id: 'make',
      label: 'Make',
      icon: 'flash-outline',
      href: '/workflows',
      description: 'Agent workflows',
      source: 'builtin' as const,
    },
  },
];

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, {
      glyphMap: {
        'chatbubbles-outline': true,
        chatbubbles: true,
        'checkbox-outline': true,
        checkbox: true,
        'flash-outline': true,
        flash: true,
      },
    }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#000',
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f00',
    accentSoft: '#400',
  };

  const glass = { border: '#333', fill: '#111' };

  return {
    useAppTheme: () => ({ colors, glass, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors; glass: typeof glass }) => unknown) =>
      factory({ colors, glass }),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-router', () => ({
  router: {
    navigate: (...args: unknown[]) => mockNavigate(...args),
  },
  usePathname: () => mockPathname,
  useGlobalSearchParams: () => mockSearchParams,
}));

jest.mock('@/features/navigation/state/bottom-navigation-context', () => ({
  useBottomNavigation: () => ({
    slots: mockSlots,
    dots: { chat: false, tasks: false, make: false },
    pinnedChannelIds: [],
    pinChannel: async () => undefined,
    unpinSlot: async () => undefined,
    quickSwitchOptions: [],
    restoreDefaults: async () => undefined,
  }),
}));

jest.mock('@/features/navigation/state/scope-context', () => ({
  useScope: () => ({
    scope: { kind: 'everything' },
    setScope: jest.fn(),
    label: 'Everything',
    options: [],
    notice: null,
  }),
}));

jest.mock('@/platform/layout/tablet-layout-context', () => ({
  useTabletLayout: () => ({ layout: mockLayout }),
}));

jest.setTimeout(30000);

function renderFooter() {
  return render(
    <NavigationFooterProvider>
      <NavigationFooter />
    </NavigationFooterProvider>
  );
}

describe('NavigationFooter', () => {
  beforeEach(() => {
    mockPathname = '/tasks';
    mockSearchParams = {};
    mockLayout.showBottomNav = true;
    mockLayout.keyboardVisible = false;
    jest.clearAllMocks();
  });

  it('mounts the three-slot footer on a main navigation route', async () => {
    const view = await renderFooter();

    expect(view.getAllByRole('tab')).toHaveLength(3);
    expect(view.getByLabelText('Open Tasks').props.accessibilityState.selected).toBe(true);
  });

  it.each([{ c: '7' }, { n: '1' }, { prompt: 'Explain this' }, { h: '1' }])(
    'hides the footer inside an active chat with %p',
    async (params) => {
      mockPathname = '/chat';
      mockSearchParams = params;

      const view = await renderFooter();

      expect(view.queryAllByRole('tab')).toHaveLength(0);
    }
  );

  it.each([
    '/settings',
    '/settings/navigation',
    '/plugin/plugin-1',
    '/agent-action',
    '/artifact',
    '/projects/project-1',
  ])('stays hidden on the detail route %s', async (pathname) => {
    mockPathname = pathname;

    const view = await renderFooter();

    expect(view.queryAllByRole('tab')).toHaveLength(0);
  });

  it('stays hidden when a tablet uses the persistent sidebar', async () => {
    mockLayout.showBottomNav = false;

    const view = await renderFooter();

    expect(view.queryAllByRole('tab')).toHaveLength(0);
  });

  it('steps aside while the keyboard is open so the composer is unobstructed', async () => {
    mockLayout.keyboardVisible = true;

    const view = await renderFooter();

    expect(view.queryAllByRole('tab')).toHaveLength(0);
  });
});
