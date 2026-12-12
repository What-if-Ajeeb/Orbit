/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { ChannelSetSheet } from '@/features/channels/ui/ChannelSetSheet';
import type { ChannelSet } from '@/engine/channels/index';

jest.setTimeout(30_000);

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(require('react-native').View, null, null),
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#111',
    surface: '#1a1a1a',
    surfaceAlt: '#222',
    border: '#333',
    text: '#eee',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    accentSoft: '#421',
    danger: '#f55',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) =>
      factory({ colors }),
  };
});

function channelSet(overrides: Partial<ChannelSet> = {}): ChannelSet {
  return {
    id: 'cs_work',
    userId: 1,
    name: 'Work',
    icon: 'briefcase-outline',
    position: 0,
    createdAt: 1,
    archivedAt: null,
    ...overrides,
  };
}

async function renderSheet(
  props: Partial<React.ComponentProps<typeof ChannelSetSheet>> = {}
) {
  const onSubmit = jest.fn(async () => undefined);
  const onClose = jest.fn();
  const view = await render(
    <ChannelSetSheet
      visible
      mode="create"
      onClose={onClose}
      onSubmit={onSubmit}
      {...props}
    />
  );

  return { view, onSubmit, onClose };
}

async function type(
  target: Parameters<typeof fireEvent.changeText>[0],
  text: string
) {
  await act(async () => {
    await fireEvent.changeText(target, text);
  });
}

async function press(target: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    await fireEvent.press(target);
  });
}

describe('ChannelSetSheet', () => {
  it('creates a set with a normalized name and the chosen icon', async () => {
    const { view, onSubmit, onClose } = await renderSheet();

    expect(view.getByLabelText('Create set').props.accessibilityState.disabled).toBe(
      true
    );

    await type(view.getByLabelText('Set name'), '  Research  ');
    await press(view.getByLabelText('Use rocket icon'));
    await press(view.getByLabelText('Create set'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Research',
        icon: 'rocket-outline',
      });
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('blocks reserved and duplicate set names', async () => {
    const { view } = await renderSheet({ sets: [channelSet({ name: 'Work' })] });

    await type(view.getByLabelText('Set name'), 'everything');
    expect(view.getByLabelText('Create set').props.accessibilityState.disabled).toBe(
      true
    );
    expect(view.getByText(/reserved for all channels/)).toBeTruthy();

    await type(view.getByLabelText('Set name'), 'work');
    expect(view.getByLabelText('Create set').props.accessibilityState.disabled).toBe(
      true
    );
    expect(view.getByText(/already exists/)).toBeTruthy();
  });

  it('renames an existing set and keeps its icon', async () => {
    const existing = channelSet();
    const { view, onSubmit } = await renderSheet({
      mode: 'edit',
      channelSet: existing,
      sets: [existing],
    });

    expect(view.getByText('Rename set')).toBeTruthy();
    expect(view.getByDisplayValue('Work')).toBeTruthy();
    expect(view.queryByText('Icon')).toBeNull();

    await type(view.getByLabelText('Set name'), 'Clients');
    await press(view.getByLabelText('Save set'));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        name: 'Clients',
        icon: 'briefcase-outline',
      });
    });
  });
});
