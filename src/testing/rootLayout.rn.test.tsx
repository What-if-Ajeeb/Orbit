/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';

import RootLayout, { ErrorBoundary } from '@/app/_layout';
import { scheduleAfterPaint } from '@/shared/utils/afterPaint';
import * as diagnostics from '@/platform/observability/diagnostics';

jest.setTimeout(30_000);

let mockThrowInProvider = false;

jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));

jest.mock('@/shared/ui/PaperThemeBridge', () => {
  return {
    PaperThemeBridge: ({ children }: { children?: React.ReactNode }) => {
      if (mockThrowInProvider) {
        throw new Error('Provider exploded on first render');
      }

      return children;
    },
  };
});

jest.mock('@/platform/observability/ui/FatalErrorScreen', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  return {
    FatalErrorScreen: () => ReactModule.createElement(View, { testID: 'fatal-fallback' }),
  };
});

jest.mock('expo-router', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');
  const Stack = ({ children }: { children?: React.ReactNode }) =>
    ReactModule.createElement(View, null, children);
  Stack.displayName = 'MockStack';
  Stack.Screen = function MockStackScreen() {
    return null;
  };
  Stack.Protected = function MockStackProtected({ children }: { children?: React.ReactNode }) {
    return ReactModule.createElement(ReactModule.Fragment, null, children);
  };

  return {
    Stack,
    SplashScreen: { hide: jest.fn(), preventAutoHideAsync: jest.fn(async () => undefined) },
  };
});

jest.mock('expo-sqlite', () => {
  const db = { getFirstAsync: async () => ({ count: 0 }) };
  return {
    SQLiteProvider: ({ children }: { children?: React.ReactNode }) => children,
    useSQLiteContext: () => db,
  };
});

jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: jest.fn(async () => undefined) }));
jest.mock('expo-secure-store', () => ({
  deleteItemAsync: jest.fn(async () => undefined),
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => undefined) }));
jest.mock('expo-constants', () => ({ expoConfig: { version: '1.10.7' } }));

jest.mock('@/platform/database/db', () => ({
  DATABASE_NAME: 'test.db',
  migrateDbIfNeeded: jest.fn(async () => undefined),
}));

jest.mock('@/platform/database/encryption', () => ({
  prepareDatabaseEncryption: jest.fn(async () => 'already-encrypted'),
  unlockEncryptedDatabase: jest.fn(async () => undefined),
}));

jest.mock('@/platform/storage/session-storage', () => ({
  clearStoredSessionToken: jest.fn(async () => undefined),
  getSessionValue: jest.fn(async () => null),
  getStoredSessionToken: jest.fn(async () => null),
  removeSessionValue: jest.fn(async () => undefined),
  setSessionValue: jest.fn(async () => undefined),
  setStoredSessionToken: jest.fn(async () => undefined),
}));

jest.mock('@/platform/auth/auth', () => ({
  destroySession: jest.fn(async () => undefined),
  getUserForSession: jest.fn(async () => null),
  listLocalAccounts: jest.fn(async () => []),
  signInWithEmail: jest.fn(),
  signUpWithEmail: jest.fn(),
  switchAccount: jest.fn(),
}));

jest.mock('@/engine/harness/spine/boot', () => ({
  HarnessProvider: ({ children }: { children?: React.ReactNode }) => children,
}));

jest.mock('@/lib/notifications', () => ({
  configureNotifications: jest.fn(async () => undefined),
}));

jest.mock('@/shared/utils/afterPaint', () => ({
  scheduleAfterPaint: jest.fn((_task: () => void, _delayMs?: number) => jest.fn()),
}));

jest.mock('@/platform/observability/diagnostics', () => ({
  clearDiagnosticReport: jest.fn(),
  clearLaunchMarker: jest.fn(async () => undefined),
  getStartupStage: jest.fn(() => 'stage'),
  installGlobalDiagnostics: jest.fn(),
  isUiReady: jest.fn(() => false),
  markLaunchStarted: jest.fn(async () => undefined),
  markStartupStage: jest.fn(),
  markUiReady: jest.fn(),
  reportDiagnostic: jest.fn(),
  subscribeUiReady: jest.fn(() => () => undefined),
}));

jest.mock('@/engine/agent-runtime/scheduler', () => ({
  recoverAgentRuntimeOnStartup: jest.fn(async () => undefined),
}));

jest.mock('@/engine/calendar/calendar-reminders', () => ({
  rebuildCalendarReminders: jest.fn(async () => undefined),
}));

describe('RootLayout', () => {
  beforeEach(() => {
    mockThrowInProvider = false;
  });

  it('renders the real provider tree without throwing', async () => {
    const view = await render(<RootLayout />);

    await act(async () => undefined);

    await waitFor(() => expect(view.toJSON()).toBeTruthy());
  });

  it('shows the provider-free fallback when a provider throws on first render', async () => {
    mockThrowInProvider = true;
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const view = await render(<RootLayout />);

    await waitFor(() => expect(view.getByTestId('fatal-fallback')).toBeTruthy());
  });

  it('uses the same fallback from the expo-router ErrorBoundary export', async () => {
    const view = await render(
      <ErrorBoundary error={new Error('Route boom')} retry={jest.fn(async () => undefined)} />
    );

    expect(view.getByTestId('fatal-fallback')).toBeTruthy();
  });

  it('deletes the launch marker only after first paint', async () => {
    jest.clearAllMocks();
    await render(<RootLayout />);

    await waitFor(() =>
      expect(scheduleAfterPaint).toHaveBeenCalledWith(
        expect.any(Function),
        500
      )
    );
    expect(diagnostics.clearLaunchMarker).not.toHaveBeenCalled();

    const call = (scheduleAfterPaint as jest.Mock).mock.calls.find(
      ([, delayMs]) => delayMs === 500
    );
    expect(call).toBeDefined();

    await act(async () => {
      (call![0] as () => void)();
    });

    await waitFor(() =>
      expect(diagnostics.clearLaunchMarker).toHaveBeenCalledTimes(1)
    );
  });
});
