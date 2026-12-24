/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, type ReactTestInstance } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { AccountSheet } from './AccountSheet';
import { AppTopBar } from './AppTopBar';
import { findTextWithoutFontFamily, flattenStyle } from '@/testing/typography-walk';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);
let mockLightMode = false;

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('@/shared/theme/context', () => {
  const theme = () => {
    const values = require('@/shared/theme/theme');
    const light = mockLightMode;

    return {
      colors: light ? values.lightColors : values.darkColors,
      isLight: light,
    };
  };

  return {
    useAppTheme: () => theme(),
    useStyles: (factory: (value: ReturnType<typeof theme>) => unknown) => factory(theme()),
  };
});

jest.mock('@/shared/ui/RobotMark', () => ({ RobotMark: () => null }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));

const mockNavigate = jest.fn();
const mockSignOut = jest.fn(async () => undefined);

jest.mock('expo-router', () => ({
  router: { navigate: (...args: unknown[]) => mockNavigate(...args) },
}));

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({
    user: { id: 1, name: 'Ajeeb Khan', email: 'ajeeb@example.com' },
    signOut: mockSignOut,
  }),
}));

async function press(element: ReactTestInstance) {
  await act(async () => {
    fireEvent.press(element);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLightMode = false;
});

describe('AppTopBar', () => {
  it('root variant exposes menu, home and account, each wired', async () => {
    const onMenu = jest.fn();
    const onLogoPress = jest.fn();
    const onAccount = jest.fn();
    const view = await render(
      <AppTopBar
        variant="root"
        onMenu={onMenu}
        onLogoPress={onLogoPress}
        onAccount={onAccount}
        initials="AK"
      />
    );

    await press(view.getByLabelText('Open menu'));
    await press(view.getByLabelText('Orbit home'));
    await press(view.getByLabelText('Account'));

    expect(onMenu).toHaveBeenCalled();
    expect(onLogoPress).toHaveBeenCalled();
    expect(onAccount).toHaveBeenCalled();
    expect(view.getByText('AK')).toBeTruthy();
  });

  it('keeps the bar edge-to-edge with equal 16dp padding and 44dp round controls', async () => {
    const view = await render(
      <AppTopBar
        variant="root"
        onMenu={jest.fn()}
        onAccount={jest.fn()}
        initials="AK"
        context={{ title: '2 need you', subtitle: 'Tap to review', state: 'needs' }}
      />
    );

    expect(flattenStyle(view.getByTestId('app-top-bar').props.style)).toMatchObject({
      paddingHorizontal: 16,
    });
    expect(flattenStyle(view.getByLabelText('Open menu').props.style)).toMatchObject({
      width: 44,
      height: 44,
      borderRadius: 22,
    });
    expect(flattenStyle(view.getByLabelText('Account').props.style)).toMatchObject({
      width: 44,
      height: 44,
    });
    expect(flattenStyle(view.getByTestId('app-top-bar-avatar').props.style)).toMatchObject({
      width: 44,
      height: 44,
      borderRadius: 22,
    });
  });

  it('always shows the bare Orbit mark with a 64dp touch target and hides the status pill when idle', async () => {
    const view = await render(
      <AppTopBar
        variant="root"
        onMenu={jest.fn()}
        onLogoPress={jest.fn()}
        onAccount={jest.fn()}
        initials="AK"
      />
    );

    const center = view.getByLabelText('Orbit home');
    expect(flattenStyle(center.props.style)).toMatchObject({
      width: 64,
      height: 64,
    });
    expect(flattenStyle(center.props.style).backgroundColor).toBeUndefined();
    expect(flattenStyle(center.props.style).borderWidth).toBeUndefined();
    expect(center.props.accessibilityLiveRegion).toBe('polite');
    expect(view.queryByLabelText('Orbit - Ready')).toBeNull();
  });

  it.each([
    ['working', 'Working on it', 'Draft Q3 report'],
    ['needs', '2 need you', 'Tap to review'],
    ['ready', '2 ready to review', 'Tap to review'],
  ] as const)('expands the %s state into a capped pill', async (state, title, subtitle) => {
    const onContextPress = jest.fn();
    const view = await render(
      <AppTopBar
        variant="root"
        onMenu={jest.fn()}
        onAccount={jest.fn()}
        onContextPress={onContextPress}
        initials="AK"
        context={{ title, subtitle, state }}
      />
    );

    const center = view.getByLabelText(`${title}, ${subtitle}`);
    expect(flattenStyle(center.props.style)).toMatchObject({ maxWidth: 220 });

    await press(center);
    expect(onContextPress).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('uses the same glass style in light mode: %s', async (light) => {
    mockLightMode = light;

    const view = await render(
      <AppTopBar
        variant="root"
        onMenu={jest.fn()}
        onLogoPress={jest.fn()}
        onAccount={jest.fn()}
        initials="ak"
      />
    );

    for (const element of [
      view.getByLabelText('Open menu'),
      view.getByTestId('app-top-bar-avatar'),
    ]) {
      const style = flattenStyle(element.props.style);
      expect(style).toMatchObject({ borderWidth: StyleSheet.hairlineWidth });
      expect(style.backgroundColor).toEqual(expect.any(String));
    }

    const mark = flattenStyle(view.getByLabelText('Orbit home').props.style);
    expect(mark.backgroundColor).toBeUndefined();
    expect(mark.borderWidth).toBeUndefined();

    expect(flattenStyle(view.getByText('ak').props.style).textTransform).toBe('capitalize');
  });

  it('renders every text with an explicit font family', async () => {
    const view = await render(
      <AppTopBar
        variant="root"
        onMenu={jest.fn()}
        onAccount={jest.fn()}
        initials="AK"
        context={{ title: '2 need you', subtitle: 'Tap to review', state: 'needs' }}
      />
    );

    expect(findTextWithoutFontFamily(view.toJSON())).toEqual([]);
  });

  it('detail variant shows the status as text and announces running work', async () => {
    const onMore = jest.fn();
    const view = await render(
      <AppTopBar
        variant="detail"
        onBack={jest.fn()}
        title="Send invoice"
        statusLabel="Needs input"
        runningCount={2}
        onMore={onMore}
      />
    );

    expect(view.getByText('Send invoice')).toBeTruthy();
    expect(view.getByText('Needs input')).toBeTruthy();

    await press(view.getByLabelText('More options, 2 tasks running'));

    expect(onMore).toHaveBeenCalled();
  });
});

describe('AccountSheet', () => {
  it('shows the account and routes to existing screens', async () => {
    const onClose = jest.fn();
    const view = await render(<AccountSheet visible onClose={onClose} initials="AK" />);

    expect(view.getByText('Ajeeb Khan')).toBeTruthy();

    await press(view.getByLabelText('Settings'));
    expect(mockNavigate).toHaveBeenCalledWith('/settings');
    expect(onClose).toHaveBeenCalled();

    await press(view.getByLabelText('Account settings'));
    expect(mockNavigate).toHaveBeenCalledWith('/settings/account');
  });

  it('signs out from the sheet', async () => {
    const view = await render(<AccountSheet visible onClose={jest.fn()} initials="AK" />);

    await press(view.getByLabelText('Sign out'));

    expect(mockSignOut).toHaveBeenCalled();
  });
});
