import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
// eslint-disable-next-line no-restricted-imports -- bare text probe for provider state
import { Text } from 'react-native';

import { getMcpToolGate } from '@/engine/mcp/gate';
import { scheduleAfterPaint } from '@/shared/utils/afterPaint';
import {
  PluginPlatformProvider,
  usePluginPlatform,
  usePluginPlatformError,
  usePluginSnapshot,
} from '@/features/plugins/state/context';

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => ({ name: 'test-db' }),
}));

jest.mock('@/shared/utils/afterPaint', () => ({
  scheduleAfterPaint: jest.fn((_task: () => void, _delayMs?: number) => jest.fn()),
}));

const mockSnapshot = {
  version: 2,
  ready: true,
  error: null,
  summaries: [],
  stats: {
    total: 0,
    installed: 0,
    running: 0,
    enabled: 0,
    disabled: 0,
    available: 0,
    errors: 0,
    updates: 0,
    bootstrapMs: 12,
    lastBootstrapError: null,
  },
  navigation: [],
  widgets: [],
  settingsSections: [],
  corePluginIds: [],
};

const mockRuntime = {
  initialize: jest.fn(async () => undefined),
  getError: jest.fn(() => null),
  subscribe: jest.fn(() => () => undefined),
  getSnapshot: jest.fn(() => mockSnapshot),
};

const mockLoadPluginPlatform = jest.fn(
  async (_options: unknown) => mockRuntime
);

jest.mock('@/features/plugins/state/platform-loader', () => ({
  loadPluginPlatform: (...args: unknown[]) => mockLoadPluginPlatform(...args),
}));

function Probe() {
  const platform = usePluginPlatform();
  const snapshot = usePluginSnapshot();
  const error = usePluginPlatformError();

  return (
    <Text testID="platform-state">
      {`${platform ? 'ready' : 'loading'}:${snapshot.version}:${snapshot.ready}:${error ?? ''}`}
    </Text>
  );
}

describe('PluginPlatformProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLoadPluginPlatform.mockReset();
    mockLoadPluginPlatform.mockResolvedValue(mockRuntime);
    mockRuntime.initialize.mockReset();
    mockRuntime.initialize.mockResolvedValue(undefined);
    mockRuntime.getError.mockReturnValue(null);
  });

  it('renders empty state and blocks MCP tools before loading after paint', async () => {
    const view = await render(
      <PluginPlatformProvider>
        <Probe />
      </PluginPlatformProvider>
    );

    expect(view.getByTestId('platform-state').props.children).toBe(
      'loading:0:false:'
    );
    expect(scheduleAfterPaint).toHaveBeenCalledTimes(1);
    expect(mockLoadPluginPlatform).not.toHaveBeenCalled();
    expect(getMcpToolGate()?.('server-1')).toMatchObject({
      allowed: false,
    });

    const task = (scheduleAfterPaint as jest.Mock).mock.calls[0][0] as () => void;

    await act(async () => {
      task();
    });

    await waitFor(() =>
      expect(view.getByTestId('platform-state').props.children).toBe(
        'ready:2:true:'
      )
    );
    expect(mockLoadPluginPlatform).toHaveBeenCalledTimes(1);
    expect(mockLoadPluginPlatform).toHaveBeenCalledWith({
      db: { name: 'test-db' },
      platform: expect.any(String),
    });
    expect(mockRuntime.initialize).toHaveBeenCalledTimes(1);
  });

  it('returns a null platform and empty snapshot outside the provider', async () => {
    const view = await render(<Probe />);

    expect(view.getByTestId('platform-state').props.children).toBe(
      'loading:0:false:'
    );
  });
});
