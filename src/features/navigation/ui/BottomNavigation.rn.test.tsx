/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import { spacing } from '@/shared/theme/theme';

import {
  BOTTOM_NAV_PILL_HEIGHT,
  BOTTOM_NAV_RESERVE,
  BottomNavigation,
  BottomNavigationBar,
  bottomNavReserve,
  isBottomNavCompact,
} from '@/features/navigation/ui/BottomNavigation';

// First render starts the navigation entrance animation; cold module startup is
// slower on CI than the default 5s.
jest.setTimeout(20_000);

const mockNavigate = jest.fn();
const mockSetScope = jest.fn();
const mockUnpinSlot = jest.fn();
const mockPinChannel = jest.fn();

const destination = (id: string, label: string, icon: string, href: string) => ({
  id,
  label,
  icon,
  href,
  description: `${label} destination`,
  source: 'builtin' as const,
});

const mockSlots = [
  {
    index: 0,
    requestedId: 'chat',
    available: true,
    destination: destination('chat', 'Chat', 'chatbubbles-outline', '/chat'),
  },
  {
    index: 1,
    requestedId: 'tasks',
    available: true,
    destination: destination('tasks', 'Tasks', 'checkbox-outline', '/tasks'),
  },
  {
    index: 2,
    requestedId: 'make',
    available: true,
    destination: destination('make', 'Make', 'flash-outline', '/workflows'),
  },
];

const channelSlot = {
  index: 2,
  destinationId: 'channel:design',
  label: 'Design',
  icon: 'color-palette-outline',
  available: true,
  channelId: 'design',
};

let mockNavValue: Record<string, unknown>;
let mockScopeValue: Record<string, unknown>;
let mockChannels: Array<{ id: string; unread: boolean; muted: boolean }>;

jest.mock('@/features/channels', () => ({
  useChannels: () => ({ channels: mockChannels }),
}));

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
        'color-palette-outline': true,
        'color-palette': true,
        'globe-outline': true,
        'albums-outline': true,
        'pin-outline': true,
        'close-circle-outline': true,
        close: true,
        checkmark: true,
      },
    }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const { darkColors, darkGlass } = require('@/shared/theme/theme');
  const theme = { colors: darkColors, glass: darkGlass, isLight: false };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-router', () => ({
  router: {
    navigate: (...args: unknown[]) => mockNavigate(...args),
  },
  usePathname: () => '/chat',
}));

jest.mock('@/features/navigation/state/bottom-navigation-context', () => ({
  useBottomNavigation: () => mockNavValue,
}));

jest.mock('@/features/navigation/state/scope-context', () => ({
  useScope: () => mockScopeValue,
}));

const scopeOptions = [
  { id: 'everything', label: 'Everything', kind: 'everything' as const },
  { id: 'design', label: 'Design', kind: 'channel' as const },
  { id: 'work', label: 'Work', kind: 'set' as const },
];

describe('BottomNavigation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockNavValue = {
      slots: mockSlots,
      dots: {},
      pinnedChannelIds: [],
      pinChannel: mockPinChannel,
      unpinSlot: mockUnpinSlot,
      restoreDefaults: jest.fn(),
    };
    mockChannels = [];
    mockScopeValue = {
      scope: { kind: 'everything' },
      setScope: mockSetScope,
      label: 'Everything',
      options: scopeOptions,
      notice: null,
    };
  });

  it('renders exactly three accessible tabs and marks the current route', async () => {
    const view = await render(
      <BottomNavigationBar slots={mockSlots} activePath="/chat" onSelect={jest.fn()} />
    );

    await act(async () => {});

    expect(view.getAllByRole('tab')).toHaveLength(3);
    expect(view.getByLabelText('Open Chat').props.accessibilityState.selected).toBe(true);
    expect(view.getByLabelText('Open Tasks').props.accessibilityState.selected).toBe(false);
  });

  it('keeps 44dp+ touch targets on every slot', async () => {
    const view = await render(
      <BottomNavigationBar slots={mockSlots} activePath="/chat" onSelect={jest.fn()} />
    );

    for (const slot of mockSlots) {
      const style = view.getByLabelText(`Open ${slot.destination.label}`).props.style;
      const flattened = Array.isArray(style)
        ? Object.assign({}, ...style.filter(Boolean))
        : style;

      expect(flattened.minHeight).toBeGreaterThanOrEqual(44);
      expect(flattened.minWidth).toBeGreaterThanOrEqual(44);
    }
  });

  it('renders channel names and announces an unavailable pinned slot', async () => {
    const view = await render(
      <BottomNavigationBar
        slots={[
          mockSlots[0],
          { ...channelSlot, available: false, index: 1 },
          mockSlots[1],
        ]}
        activePath="/chat"
      />
    );

    await act(async () => {});

    expect(view.getByText('Design')).toBeTruthy();
    expect(view.getByLabelText('Open Design, unavailable').props.accessibilityState).toMatchObject(
      { disabled: true }
    );
  });

  it('renders unread dots on Chat and pinned channels and a needs-input dot on Tasks', async () => {
    const view = await render(
      <BottomNavigationBar
        slots={[mockSlots[0], channelSlot, mockSlots[1]]}
        activePath={null}
        onSelect={jest.fn()}
        dots={{ chat: true, tasks: true, design: true }}
      />
    );

    await act(async () => {});

    expect(
      view.getByTestId('footer-dot-chat', { includeHiddenElements: true })
    ).toBeTruthy();
    expect(
      view.getByTestId('footer-dot-tasks', { includeHiddenElements: true })
    ).toBeTruthy();
    expect(
      view.getByTestId('footer-dot-channel:design', { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it('hides labels on very narrow widths while keeping the icons accessible', async () => {
    expect(isBottomNavCompact(320)).toBe(true);
    expect(isBottomNavCompact(390)).toBe(false);

    const view = await render(
      <BottomNavigationBar slots={mockSlots} activePath="/chat" compact />
    );

    await act(async () => {});

    expect(view.queryByText('Chat')).toBeNull();
    expect(view.getByLabelText('Open Chat')).toBeTruthy();
  });

  it('shows an unread dot on a pinned channel from the live channel state', async () => {
    mockChannels = [{ id: 'design', unread: true, muted: false }];
    mockNavValue = {
      ...mockNavValue,
      slots: [mockSlots[0], channelSlot, mockSlots[1]],
      pinnedChannelIds: ['design'],
    };

    const view = await render(<BottomNavigation />);
    await act(async () => {});

    expect(
      view.getByTestId('footer-dot-channel:design', { includeHiddenElements: true })
    ).toBeTruthy();
  });

  it('reports a long-press with the normalized slot', async () => {
    const onLongPressSlot = jest.fn();
    const view = await render(
      <BottomNavigationBar
        slots={[mockSlots[0], channelSlot, mockSlots[1]]}
        activePath={null}
        onSelect={jest.fn()}
        onLongPressSlot={onLongPressSlot}
      />
    );

    await act(async () => {
      fireEvent(view.getByLabelText('Open Design'), 'longPress');
    });

    expect(onLongPressSlot).toHaveBeenCalledWith(
      expect.objectContaining({ destinationId: 'channel:design', channelId: 'design' })
    );
  });

  it('disables presses in preview mode', async () => {
    const onSelect = jest.fn();
    const view = await render(
      <BottomNavigationBar slots={mockSlots} activePath={null} onSelect={onSelect} preview />
    );

    await act(async () => {
      fireEvent.press(view.getByLabelText('Open Chat'));
    });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('navigates to the selected destination href', async () => {
    const view = await render(<BottomNavigation />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Open Make'));
    });

    expect(mockNavigate).toHaveBeenCalledWith('/workflows');
  });

  it('opens each slot’s own destination', async () => {
    const view = await render(<BottomNavigation />);

    for (const slot of mockSlots) {
      mockNavigate.mockClear();

      await act(async () => {
        fireEvent.press(view.getByLabelText(`Open ${slot.destination.label}`));
      });

      expect(mockNavigate).toHaveBeenCalledWith(slot.destination.href);
    }
  });

  it('opens the quick switcher from the Chat slot and sets the scope', async () => {
    const view = await render(<BottomNavigation />);

    await act(async () => {
      fireEvent(view.getByLabelText('Open Chat'), 'longPress');
    });

    expect(view.getByText('Quick switch')).toBeTruthy();
    expect(view.getByLabelText('Work, set')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Design, channel'));
    });

    expect(mockSetScope).toHaveBeenCalledWith({ kind: 'channel', channelId: 'design' });
  });

  it('pins a channel by replacing a chosen slot', async () => {
    mockNavValue = { ...mockNavValue, slots: mockSlots };
    const view = await render(<BottomNavigation />);

    await act(async () => {
      fireEvent(view.getByLabelText('Open Chat'), 'longPress');
    });
    await act(async () => {
      fireEvent(view.getByLabelText('Design, channel'), 'longPress');
    });

    expect(view.getByText('Replace which one?')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Pin Design to slot 2, replacing Tasks'));
    });

    expect(mockPinChannel).toHaveBeenCalledWith('design', 1);
  });

  it('unpins a pinned slot through its long-press sheet', async () => {
    mockNavValue = {
      ...mockNavValue,
      slots: [mockSlots[0], channelSlot, mockSlots[1]],
      pinnedChannelIds: ['design'],
    };
    const view = await render(<BottomNavigation />);

    await act(async () => {
      fireEvent(view.getByLabelText('Open Design'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Unpin slot 3'));
    });

    expect(mockUnpinSlot).toHaveBeenCalledWith(2);
  });

  it('renders a floating pill lifted above the bottom safe area', async () => {
    const view = await render(<BottomNavigation />);
    const pill = view.getByTestId('bottom-navigation-pill');

    expect(pill.props.style).toEqual(
      expect.objectContaining({ minHeight: BOTTOM_NAV_PILL_HEIGHT })
    );
    expect(pill.parent?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ bottom: 10 })])
    );
    expect(BOTTOM_NAV_RESERVE).toBeGreaterThan(BOTTOM_NAV_PILL_HEIGHT);
    expect(bottomNavReserve(34)).toBe(BOTTOM_NAV_PILL_HEIGHT + 34 + spacing.md);
  });
});
