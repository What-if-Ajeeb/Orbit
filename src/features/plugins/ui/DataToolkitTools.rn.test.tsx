/* eslint-disable @typescript-eslint/no-require-imports */
import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import {
  DATA_TOOLKIT_TOOLS,
  DataToolkitToolList,
  DataToolkitToolRow,
} from '@/features/plugins/ui/DataToolkitTools';

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, { glyphMap: new Proxy({}, { get: () => true }) }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    accentSoft: '#420',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

describe('DataToolkitToolList', () => {
  it('shows every tool with a plain one-liner and a read-only badge', async () => {
    const view = await render(<DataToolkitToolList />);

    expect(view.getAllByText('Read-only')).toHaveLength(DATA_TOOLKIT_TOOLS.length);

    for (const tool of DATA_TOOLKIT_TOOLS) {
      expect(view.getByText(tool.name)).toBeTruthy();
      expect(view.getByText(tool.description)).toBeTruthy();
    }
  });

  it('never shows a raw tool id', async () => {
    const view = await render(<DataToolkitToolList />);

    for (const tool of DATA_TOOLKIT_TOOLS) {
      expect(view.queryByText(tool.id)).toBeNull();
    }
  });

  it('explains what it can do with shared data in plain words', async () => {
    const view = await render(<DataToolkitToolList />);

    expect(view.getByText(/look at files you share/)).toBeTruthy();
    expect(view.getByText(/cannot change them/)).toBeTruthy();
  });

  it('opens a tool from its row and marks the selected row', async () => {
    const onSelectTool = jest.fn();
    const view = await render(
      <DataToolkitToolList onSelectTool={onSelectTool} selectedToolId="dedupe_compare" />
    );

    expect(view.getByLabelText(/^Find duplicates\./).props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(view.getByLabelText(/^Reshape JSON\./).props.accessibilityState).toMatchObject({
      selected: false,
    });

    fireEvent.press(view.getByLabelText(/^Reshape JSON\./));
    expect(onSelectTool).toHaveBeenCalledWith(DATA_TOOLKIT_TOOLS[0]);
  });

  it('keeps a static row readable as text with the risk in the label', async () => {
    const view = await render(<DataToolkitToolRow tool={DATA_TOOLKIT_TOOLS[0]} />);

    expect(view.getByLabelText(/^Reshape JSON\..*Read-only; nothing changes\.$/)).toBeTruthy();
  });
});
