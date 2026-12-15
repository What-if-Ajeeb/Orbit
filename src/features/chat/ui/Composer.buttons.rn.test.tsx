/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { StyleSheet } from 'react-native';

import { Composer } from '@/features/chat/ui/Composer';
import type { VoiceInput } from '@/platform/voice/voice-input';

jest.setTimeout(30_000);

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(View, null, null),
    glyphMap: {},
  };
});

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
    danger: '#b23c3c',
    blue: '#3567a8',
    inverse: '#241f1b',
    onInverse: '#fff',
  };

  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/features/channels/ui/useChannelPlugins', () => ({
  pluginIcon: () => 'extension-puzzle-outline',
}));

jest.mock('@/shared/hooks/useMotion', () => ({
  usePressScale: () => ({
    animatedStyle: {},
    onPressIn: jest.fn(),
    onPressOut: jest.fn(),
  }),
  usePulse: () => new (require('react-native').Animated.Value)(1),
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => false,
}));

jest.mock('@/platform/haptics/haptics', () => ({ haptic: jest.fn() }));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => '1'),
  setItemAsync: jest.fn(async () => undefined),
}));

function makeVoice(overrides: Partial<VoiceInput> = {}): VoiceInput {
  return {
    available: true,
    listening: false,
    error: null,
    start: jest.fn(async () => undefined),
    stop: jest.fn(),
    cancel: jest.fn(),
    ...overrides,
  };
}

async function renderComposer(
  overrides: Partial<React.ComponentProps<typeof Composer>> = {}
) {
  return render(
    <Composer
      value=""
      onChangeText={jest.fn()}
      onSend={jest.fn()}
      canSend
      isSending={false}
      onStop={jest.fn()}
      placeholder="Message"
      attachments={[]}
      onRemoveAttachment={jest.fn()}
      showAddMenu={false}
      onAdd={jest.fn()}
      voice={makeVoice()}
      {...overrides}
    />
  );
}

describe('Composer action button', () => {
  it('opens the add sheet from the plus button', async () => {
    const onAdd = jest.fn();
    const view = await renderComposer({ showAddMenu: true, onAdd });

    fireEvent.press(view.getByLabelText('Add'));

    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('shows the mic and voice mode when empty', async () => {
    const voice = makeVoice();
    const view = await renderComposer({ voice });

    expect(view.getByLabelText('Dictate')).toBeTruthy();
    expect(view.getByLabelText('Voice mode')).toBeTruthy();
    expect(view.getByTestId('waveform-icon')).toBeTruthy();
    expect(view.getAllByTestId('waveform-bar')).toHaveLength(5);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Dictate'));
    });
    expect(voice.start).toHaveBeenCalledTimes(1);
  });

  it('opens voice mode from the waveform button', async () => {
    const onOpenVoiceMode = jest.fn();
    const view = await renderComposer({ onOpenVoiceMode });

    await act(async () => {
      fireEvent.press(view.getByLabelText('Voice mode'));
    });

    expect(onOpenVoiceMode).toHaveBeenCalledTimes(1);
  });

  it('hides both voice controls when speech recognition is unavailable', async () => {
    const view = await renderComposer({ voice: makeVoice({ available: false }) });

    expect(view.queryByLabelText('Dictate')).toBeNull();
    expect(view.queryByLabelText('Voice mode')).toBeNull();
  });

  it('shows the voice hint once and dismisses it', async () => {
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);
    const view = await renderComposer();

    expect(await view.findByText('Tap the waveform for Voice mode')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Dismiss voice hint'));
    });

    expect(view.queryByText('Tap the waveform for Voice mode')).toBeNull();
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('orbit.voiceHintSeen.v1', '1');
  });

  it('shows send when there is text and sends', async () => {
    const onSend = jest.fn();
    const view = await renderComposer({ value: 'Hello', onSend });

    fireEvent.press(view.getByLabelText('Send message'));

    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('shows the mic stop state while dictating and keeps voice mode disabled', async () => {
    const voice = makeVoice({ listening: true });
    const view = await renderComposer({ voice });

    expect(view.getByLabelText('Dictate').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(view.getByLabelText('Voice mode')).toBeDisabled();

    fireEvent.press(view.getByLabelText('Dictate'));

    expect(voice.stop).toHaveBeenCalledTimes(1);
  });

  it('shows stop while responding and stops the turn', async () => {
    const onStop = jest.fn();
    const view = await renderComposer({ isSending: true, onStop });

    fireEvent.press(view.getByLabelText('Stop Orbit'));

    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('keeps the action touch target at least 44dp', async () => {
    const view = await renderComposer({ value: 'Hello' });
    const style = StyleSheet.flatten(view.getByLabelText('Send message').props.style);

    expect(style.height).toBeGreaterThanOrEqual(44);
    expect(style.width).toBeGreaterThanOrEqual(44);
  });

  it('renders one bordered container and a borderless input', async () => {
    const view = await renderComposer();
    const container = StyleSheet.flatten(view.getByTestId('composer-container').props.style);
    const input = StyleSheet.flatten(view.getByTestId('composer-input').props.style);

    expect(container.borderWidth).toBe(1.5);
    expect(input.borderWidth).toBeUndefined();
    expect(input.backgroundColor).toBeUndefined();
  });

  it('changes only the border color on focus', async () => {
    const view = await renderComposer();
    const idle = StyleSheet.flatten(view.getByTestId('composer-container').props.style);

    await act(async () => {
      fireEvent(view.getByTestId('composer-input'), 'focus');
    });

    const focused = StyleSheet.flatten(view.getByTestId('composer-container').props.style);
    expect(focused.borderWidth).toBe(idle.borderWidth);
    expect(focused.borderWidth).toBe(1.5);
    expect(focused.borderColor).toBe('#c65f2e');
  });

  it('centers one line and grows to five lines before scrolling', async () => {
    const view = await renderComposer();

    expect(view.getByTestId('composer-input').props.textAlignVertical).toBe('center');

    await act(async () => {
      fireEvent(view.getByTestId('composer-input'), 'contentSizeChange', {
        nativeEvent: { contentSize: { height: 22 * 5 } },
      });
    });

    const fiveLines = StyleSheet.flatten(view.getByTestId('composer-input').props.style);
    expect(fiveLines.height).toBe(22 * 5 + 24);
    expect(view.getByTestId('composer-input').props.scrollEnabled).toBe(true);

    await act(async () => {
      fireEvent(view.getByTestId('composer-input'), 'contentSizeChange', {
        nativeEvent: { contentSize: { height: 22 * 6 } },
      });
    });

    const sixLines = StyleSheet.flatten(view.getByTestId('composer-input').props.style);
    expect(sixLines.height).toBe(22 * 5 + 24);
  });
});
