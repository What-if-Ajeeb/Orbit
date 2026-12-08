/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import { ToolStatusList } from '@/features/chat/ui/ToolStatusList';
import type { ToolExecutionEvent } from '@/engine/chat/chat';

jest.setTimeout(30_000);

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
    background: '#000',
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f00',
    success: '#0f0',
    danger: '#f00',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

const events: ToolExecutionEvent[] = [
  {
    id: 'event-1',
    toolName: 'files.read',
    status: 'success',
    startedAt: 1,
    summary: 'Read file',
    detail: 'notes.md',
  },
  {
    id: 'event-2',
    toolName: 'web.search',
    status: 'success',
    startedAt: 2,
    summary: 'Searched the web',
  },
];

describe('ToolStatusList', () => {
  it('collapses tool chatter into one expandable row', async () => {
    const view = await render(<ToolStatusList events={events} />);

    expect(view.getByText('Used 2 tools')).toBeTruthy();
    expect(view.queryByText('Read file')).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Show Used 2 tools details'));
    });

    expect(view.getByText('Read file')).toBeTruthy();
    expect(view.getByText('Searched the web')).toBeTruthy();
    expect(view.getByLabelText('Hide Used 2 tools details')).toBeTruthy();
  });

  it('renders nothing for an empty list', async () => {
    const view = await render(<ToolStatusList events={[]} />);
    expect(view.toJSON()).toBeNull();
  });
});
