/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import { Composer } from '@/features/chat/ui/Composer';
import type { PluginMentionCandidate } from '@/engine/plugins/mentions';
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

const voice: VoiceInput = {
  available: false,
  listening: false,
  error: null,
  start: async () => undefined,
  stop: () => undefined,
  cancel: () => undefined,
};

const weather: PluginMentionCandidate = {
  id: 'weather',
  name: 'Weather',
  icon: 'partly-sunny-outline',
  available: true,
  exposesTools: true,
};

const disabled: PluginMentionCandidate = {
  id: 'mail',
  name: 'Mail',
  icon: 'mail-outline',
  available: false,
  exposesTools: true,
};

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
      voice={voice}
      {...overrides}
    />
  );
}

describe('Composer plugin mentions', () => {
  it('offers running tool plugins and inserts a plain-text token', async () => {
    const onChangeText = jest.fn();
    const screen = await renderComposer({
      value: 'ask @Wea',
      onChangeText,
      mentionOptions: [weather, disabled],
    });

    expect(screen.getByLabelText('Use Weather')).toBeTruthy();
    expect(screen.queryByLabelText('Use Mail')).toBeNull();

    fireEvent.press(screen.getByLabelText('Use Weather'));

    expect(onChangeText).toHaveBeenCalledWith('ask @[Weather] ');
  });

  it('hides the picker when every matching plugin is unavailable', async () => {
    const screen = await renderComposer({
      value: 'ask @Ma',
      mentionOptions: [weather, disabled],
    });

    expect(screen.queryByLabelText('Use Mail')).toBeNull();
    expect(screen.queryByText('Mail')).toBeNull();
  });

  it('renders resolved mention chips, the inline notice, and removes a chip', async () => {
    const onChangeText = jest.fn();
    const onRemoveMention = jest.fn();
    const screen = await renderComposer({
      value: 'ask @[Weather] and @[Nope]',
      onChangeText,
      mentions: [{ id: 'weather', name: 'Weather', icon: 'partly-sunny-outline' }],
      mentionNotice: 'No available plugin named “Nope” was found, so it won’t be used.',
      onRemoveMention,
    });

    expect(screen.getByText('Weather')).toBeTruthy();
    expect(
      screen.getByText('No available plugin named “Nope” was found, so it won’t be used.')
    ).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Remove Weather mention'));

    expect(onRemoveMention).toHaveBeenCalledWith('weather');
    expect(onChangeText).not.toHaveBeenCalled();
  });

  it('does not reopen the picker inside an inserted token', async () => {
    const screen = await renderComposer({
      value: 'ask @[',
      mentionOptions: [weather],
    });

    expect(screen.queryByLabelText('Use Weather')).toBeNull();
  });
});
