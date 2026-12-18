/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import {
  initialVoiceSession,
  type VoiceSessionStatus,
} from '@/features/voice/model/voiceSessionReducer';

import { VoiceScreen } from './VoiceScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);

const mockActivate = jest.fn();
const mockDeactivate = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
let mockLight = false;
let mockVoice: ReturnType<typeof fixture>;
let mockVoiceOptions: Record<string, unknown> = {};

async function renderScreen() {
  return render(<VoiceScreen conversationId={7} />);
}

function fixture(overrides: Record<string, unknown> = {}) {
  return {
    activeId: 7,
    attachments: [],
    close: jest.fn(),
    eventLog: [],
    interim: '',
    isSending: false,
    level: 0,
    messages: [],
    pendingApproval: false,
    ready: true,
    session: initialVoiceSession({ now: 0 }),
    setAttachments: jest.fn(),
    setSpokenReplies: jest.fn(),
    spokenReplies: true,
    streamedText: '',
    tapMic: jest.fn(),
    voiceError: null,
    latestToolName: null,
    ...overrides,
  };
}

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (...args: unknown[]) => {
    mockActivate(...args);
    return { catch: () => undefined };
  },
  deactivateKeepAwake: (...args: unknown[]) => {
    mockDeactivate(...args);
    return { catch: () => undefined };
  },
}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));

jest.mock('@/features/voice/hooks/useVoiceMode', () => ({
  useVoiceMode: (options: Record<string, unknown>) => {
    mockVoiceOptions = options;
    return mockVoice;
  },
}));

jest.mock('@/features/channels', () => ({
  useChannels: () => ({
    channels: [
      {
        id: 'ch_travel',
        name: 'Travel',
        purpose: 'Trips',
        pluginId: null,
        onlyBoundPluginTools: false,
      },
    ],
  }),
}));

jest.mock('@/features/chat', () => {
  const actual = jest.requireActual('@/features/chat/ui/friendly-step');
  return {
    AddToChatSheet: () => null,
    friendlyStepLabel: actual.friendlyStepLabel,
  };
});

jest.mock('./VoiceOrb', () => ({ VoiceOrb: () => null }));
jest.mock('./VoiceDiagnosticsSheet', () => ({ VoiceDiagnosticsSheet: () => null }));

jest.mock('@/shared/ui/Brand', () => {
  const ReactModule = require('react');
  return { Brand: () => ReactModule.createElement(require('react-native').View, null, null) };
});

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

jest.mock('@/shared/theme/context', () => {
  const theme = () => {
    const values = require('@/shared/theme/theme');
    const light = mockLight;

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

describe('VoiceScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLight = false;
    mockVoice = fixture();
  });

  const statuses: VoiceSessionStatus[] = [
    'idle',
    'onboarding',
    'listening',
    'thinking',
    'speaking',
    'paused',
    'error',
  ];

  it.each(statuses)('renders the %s state', async (status) => {
    mockVoice = fixture({
      session: { ...initialVoiceSession({ now: 0 }), status },
    });

    const view = await renderScreen();

    expect(view.getByTestId('voice-screen')).toBeTruthy();
    expect(view.getByTestId('voice-controls')).toBeTruthy();
  });

  it.each([
    ['idle', 'Start listening'],
    ['onboarding', 'Start listening'],
    ['listening', 'Pause listening'],
    ['thinking', 'Orbit is thinking'],
    ['speaking', 'Interrupt Orbit'],
    ['paused', 'Resume listening'],
    ['error', 'Start listening'],
  ] as const)('labels the mic in %s as %s', async (status, label) => {
    mockVoice = fixture({
      session: { ...initialVoiceSession({ now: 0 }), status },
    });
    const view = await renderScreen();

    expect(view.getByLabelText(label)).toBeTruthy();
  });

  it('never prints a tool name', async () => {
    mockVoice = fixture({
      session: { ...initialVoiceSession({ now: 0 }), status: 'thinking' },
      latestToolName: 'web_search',
    });
    const view = await renderScreen();

    expect(view.getByText('Searching the web')).toBeTruthy();
    expect(view.queryByText('web_search')).toBeNull();
  });

  it('shows the approval line and opens chat', async () => {
    mockVoice = fixture({ pendingApproval: true });
    const view = await renderScreen();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Open approval in chat'));
    });

    expect(view.getByText('I need your approval')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: '/chat', params: expect.objectContaining({ c: '7' }) })
    );
  });

  it('shows Try again and Type instead on error', async () => {
    mockVoice = fixture({
      session: { ...initialVoiceSession({ now: 0 }), status: 'error' },
      voiceError: 'Microphone permission was denied.',
      interim: 'half a thought',
    });
    const view = await renderScreen();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Try again'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Type instead'));
    });

    expect(mockVoice.tapMic).toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith(
      expect.objectContaining({
        pathname: '/chat',
        params: expect.objectContaining({ prompt: 'half a thought' }),
      })
    );
  });

  it('changes the recognition language from the dock', async () => {
    const view = await renderScreen();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Recognition language: English'));
    });
    await act(async () => {
      fireEvent.press(await view.findByText('Hindi'));
    });

    await waitFor(() => expect(mockVoiceOptions.language).toBe('hi-IN'));
  });

  it('disables the mic until the conversation is ready', async () => {
    mockVoice = fixture({ ready: false });
    const view = await renderScreen();

    expect(view.getByLabelText('Loading conversation')).toBeDisabled();
  });

  it('passes the current agent and channel context into voice mode', async () => {
    await render(<VoiceScreen conversationId={7} agentId="master" channelId="ch_travel" />);

    expect(mockVoiceOptions).toMatchObject({
      agent: expect.objectContaining({ id: 'master' }),
      channelId: 'ch_travel',
      channelPurpose: 'Trips',
      onlyBoundPluginTools: false,
    });
  });

  it.each([false, true])('renders in light mode: %s', async (light) => {
    mockLight = light;
    const view = await renderScreen();

    expect(view.getByTestId('voice-screen')).toBeTruthy();
  });

  it('wires the controls to the driver events', async () => {
    const view = await renderScreen();

    await act(async () => {
      fireEvent.press(view.getByTestId('voice-mic'));
    });
    await act(async () => {
      fireEvent.press(view.getByTestId('voice-speaker'));
    });
    await act(async () => {
      fireEvent.press(view.getByTestId('voice-close'));
    });

    expect(mockVoice.tapMic).toHaveBeenCalled();
    expect(mockVoice.setSpokenReplies).toHaveBeenCalledWith(false);
    expect(mockVoice.close).toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: '/chat' })
    );
  });

  it('keeps the screen awake only while the session is active', async () => {
    mockVoice = fixture({
      session: { ...initialVoiceSession({ now: 0 }), status: 'listening' },
    });
    const view = await renderScreen();

    await waitFor(() => expect(mockActivate).toHaveBeenCalledWith('orbit-voice-mode'));

    mockVoice = fixture({
      session: { ...initialVoiceSession({ now: 0 }), status: 'paused' },
    });
    view.rerender(<VoiceScreen conversationId={7} />);

    await waitFor(() => expect(mockDeactivate).toHaveBeenCalledWith('orbit-voice-mode'));
  });
});
