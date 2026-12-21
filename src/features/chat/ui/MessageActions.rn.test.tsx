/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Share, StyleSheet } from 'react-native';
import * as Speech from 'expo-speech';

import { MessageActions } from '@/features/chat/ui/MessageActions';
import type { ChatMessage } from '@/engine/chat/chat';

jest.setTimeout(30_000);

const mockCopy = jest.fn(async (_text: string) => undefined);
const mockAnnounce = jest.fn();

jest.mock('expo-clipboard', () => ({
  setStringAsync: (...args: unknown[]) => mockCopy(...args),
}));

jest.mock('@/platform/observability/announcements', () => ({
  announce: (...args: unknown[]) => mockAnnounce(...args),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');

  return {
    __esModule: true,
    default: () => ReactModule.createElement(require('react-native').View, null, null),
    glyphMap: {},
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#111',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    accent: '#f00',
    accentSoft: '#311',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

function message(role: ChatMessage['role'] = 'assistant'): ChatMessage {
  return {
    id: 1,
    role,
    content: 'A clear answer you can reuse.',
    traces: [],
    artifacts: [],
    createdAt: 1,
  };
}

describe('MessageActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('offers only real assistant actions beneath a reply', async () => {
    const view = await render(<MessageActions message={message()} onRegenerate={jest.fn()} />);

    expect(view.getByLabelText('Copy message')).toBeTruthy();
    expect(view.getByLabelText('Share message')).toBeTruthy();
    expect(view.getByLabelText('Listen to message')).toBeTruthy();
    expect(view.getByLabelText('Regenerate reply')).toBeTruthy();
    expect(view.queryByLabelText('Edit message')).toBeNull();
  });

  it('keeps every action at a 44dp touch target', async () => {
    const view = await render(<MessageActions message={message()} onRegenerate={jest.fn()} />);
    const style = StyleSheet.flatten(view.getByLabelText('Copy message').props.style);

    expect(style.height).toBeGreaterThanOrEqual(44);
    expect(style.minWidth).toBeGreaterThanOrEqual(44);
  });

  it('offers edit instead of reply actions beneath a user message', async () => {
    const view = await render(<MessageActions message={message('user')} onEdit={jest.fn()} />);

    expect(view.getByLabelText('Copy message')).toBeTruthy();
    expect(view.getByLabelText('Edit message')).toBeTruthy();
    expect(view.queryByLabelText('Share message')).toBeNull();
    expect(view.queryByLabelText('Listen to message')).toBeNull();
    expect(view.queryByLabelText('Regenerate reply')).toBeNull();
  });

  it('copies the reply to the clipboard', async () => {
    const view = await render(<MessageActions message={message()} />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Copy message'));
    });

    await waitFor(() => expect(mockCopy).toHaveBeenCalledWith('A clear answer you can reuse.'));
    expect(mockAnnounce).toHaveBeenCalledWith('Copied to clipboard');
  });

  it('shares the reply through the native share sheet', async () => {
    const view = await render(<MessageActions message={message()} />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Share message'));
    });

    await waitFor(() =>
      expect(Share.share).toHaveBeenCalledWith(
        { message: 'A clear answer you can reuse.' },
        { dialogTitle: 'Share reply' }
      )
    );
  });

  it('reads the reply aloud and stops on demand', async () => {
    const view = await render(<MessageActions message={message()} />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Listen to message'));
    });

    expect(Speech.speak).toHaveBeenCalledWith(
      'A clear answer you can reuse.',
      expect.objectContaining({ onDone: expect.any(Function) })
    );
    expect(view.getByLabelText('Stop listening')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Stop listening'));
    });

    expect(Speech.stop).toHaveBeenCalled();
    expect(view.getByLabelText('Listen to message')).toBeTruthy();
  });

  it('wires regenerate to the supplied handler', async () => {
    const onRegenerate = jest.fn();
    const view = await render(<MessageActions message={message()} onRegenerate={onRegenerate} />);

    await act(async () => {
      fireEvent.press(view.getByLabelText('Regenerate reply'));
    });

    expect(onRegenerate).toHaveBeenCalledTimes(1);
  });
});
