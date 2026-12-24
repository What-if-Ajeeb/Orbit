/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { PixelRatio } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

import { flattenStyle } from '@/testing/typography-walk';

import { chatHeaderModel } from './chatHeaderModel';
import { ChatTopBar } from './ChatTopBar';

let mockLight = false;

jest.mock('@/shared/theme/context', () => {
  const theme = () => {
    const values = require('@/shared/theme/theme');
    return {
      colors: mockLight ? values.lightColors : values.darkColors,
      glass: mockLight ? values.lightGlass : values.darkGlass,
      isLight: mockLight,
    };
  };

  return {
    useAppTheme: () => theme(),
    useStyles: (factory: (value: ReturnType<typeof theme>) => unknown) => factory(theme()),
  };
});

jest.mock('@/shared/ui/Brand', () => {
  const ReactModule = require('react');
  return { Brand: () => ReactModule.createElement(require('react-native').View, null, null) };
});

jest.mock('@/shared/hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));

jest.mock('@/shared/hooks/useMotion', () => ({
  usePulse: () => new (require('react-native').Animated.Value)(1),
  usePressScale: () => ({
    animatedStyle: { transform: [{ scale: new (require('react-native').Animated.Value)(1) }] },
    onPressIn: () => {},
    onPressOut: () => {},
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);
  return { __esModule: true, default: Object.assign(Icon, { glyphMap: {} }) };
});

async function renderBar(
  model: ReturnType<typeof chatHeaderModel>,
  overrides: Partial<React.ComponentProps<typeof ChatTopBar>> = {}
) {
  const onLeftPress = jest.fn();
  const onPress = jest.fn();
  const onMore = jest.fn();
  const view = await render(
    <ChatTopBar
      model={model}
      onLeftPress={onLeftPress}
      onPress={onPress}
      onMore={onMore}
      {...overrides}
    />
  );

  return { view, onLeftPress, onPress, onMore };
}

describe('ChatTopBar', () => {
  beforeEach(() => {
    mockLight = false;
  });

  it('renders the main context and wires all three controls', async () => {
    const { view, onLeftPress, onPress, onMore } = await renderBar(
      chatHeaderModel({ context: 'main', title: 'Hi', agentName: 'Master Agent' })
    );

    expect(view.getByText('Hi')).toBeTruthy();
    expect(view.getByText('Main thread · Master Agent')).toBeTruthy();
    await act(async () => {
      fireEvent.press(view.getByLabelText('Open menu'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Switch conversation: Hi'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Chat options'));
    });

    expect(onLeftPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['channel', chatHeaderModel({ context: 'channel', channelName: 'travel', bindingName: 'Slack' }), 'travel', 'Channel · Slack', 'Open menu'],
    ['history', chatHeaderModel({ context: 'history', title: 'Hi', historyDate: 'Dec 14' }), 'Hi', 'Chat history · Dec 14', 'Back'],
    ['task', chatHeaderModel({ context: 'task', title: 'Draft', taskStatus: 'Needs review' }), 'Draft', 'Needs review', 'Back'],
  ] as const)('renders the %s context', async (_name, model, title, subtitle, left) => {
    const { view } = await renderBar(model);
    expect(view.getByText(title)).toBeTruthy();
    expect(view.getByText(subtitle)).toBeTruthy();
    expect(view.getByLabelText(left)).toBeTruthy();
  });

  it('overrides the left and overflow labels for task detail', async () => {
    const { view } = await renderBar(
      chatHeaderModel({ context: 'task', title: 'Draft', taskStatus: 'Needs review' }),
      { leftLabel: 'Back to tasks', moreLabel: 'Task options', pillAccessibilityLabel: 'Task options: Draft' }
    );

    expect(view.getByLabelText('Back to tasks')).toBeTruthy();
    expect(view.getByLabelText('Task options')).toBeTruthy();
    expect(view.getByLabelText('Task options: Draft')).toBeTruthy();
  });

  it('shows the error status text', async () => {
    const { view } = await renderBar(
      chatHeaderModel({ context: 'main', title: 'Hi', status: 'error' })
    );

    expect(view.getByText('Could not finish')).toBeTruthy();
  });

  it('compacts by hiding the subtitle', async () => {
    const { view } = await renderBar(
      chatHeaderModel({ context: 'main', title: 'Hi', agentName: 'Master' }),
      { compact: true }
    );

    expect(view.queryByText('Main thread · Master')).toBeNull();
  });

  it('distinguishes attention and running dots', async () => {
    const attention = await renderBar(
      chatHeaderModel({ context: 'main', title: 'Hi', needsInputElsewhere: true })
    );
    expect(attention.view.getByTestId('conversation-dot-attention')).toBeTruthy();
    expect(attention.view.getByLabelText('Chat options, attention needed')).toBeTruthy();
    await act(async () => {
      attention.view.unmount();
    });

    const running = await renderBar(
      chatHeaderModel({ context: 'main', title: 'Hi', runningElsewhere: true })
    );
    expect(running.view.getByTestId('conversation-dot-running')).toBeTruthy();
    expect(running.view.getByLabelText('Chat options')).toBeTruthy();
  });

  it('caps the pill at 420dp for tablets', async () => {
    const { view } = await renderBar(chatHeaderModel({ context: 'main', title: 'Hi' }));
    expect(flattenStyle(view.getByLabelText('Switch conversation: Hi').props.style)).toMatchObject(
      { maxWidth: 420 }
    );
  });

  it('keeps text unclipped at a simulated 200% font scale', async () => {
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2);
    const { view } = await renderBar(chatHeaderModel({ context: 'main', title: 'Hi' }));

    expect(flattenStyle(view.getByText('Hi').props.style).height).toBeUndefined();
    jest.restoreAllMocks();
  });

  it.each([false, true])('renders in light mode: %s', async (light) => {
    mockLight = light;
    const { view } = await renderBar(chatHeaderModel({ context: 'main', title: 'Hi' }));
    const values = require('@/shared/theme/theme');
    const expected = light ? values.lightColors.surface : '#333333';

    expect(
      flattenStyle(view.getByLabelText('Switch conversation: Hi').props.style).backgroundColor
    ).toBe(expected);
  });
});
