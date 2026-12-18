/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';

import RootLayout from '@/app/_layout';

jest.setTimeout(30_000);

jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));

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

jest.mock('@/engine/agent-runtime/scheduler', () => ({
  recoverAgentRuntimeOnStartup: jest.fn(async () => undefined),
}));

jest.mock('@/engine/calendar/calendar-reminders', () => ({
  rebuildCalendarReminders: jest.fn(async () => undefined),
}));

describe('RootLayout', () => {
  it('renders the real provider tree without throwing', async () => {
    const view = await render(<RootLayout />);

    await act(async () => undefined);

    await waitFor(() => expect(view.toJSON()).toBeTruthy());
  });
});
