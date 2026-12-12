/* eslint-disable @typescript-eslint/no-require-imports */
import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import {
  DataToolkitRunCard,
  DataToolkitRunEmpty,
} from '@/features/plugins/ui/DataToolkitRunCard';
import { DATA_TOOLKIT_TOOLS } from '@/features/plugins/ui/DataToolkitTools';

jest.setTimeout(30_000);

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
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

const TOOL = DATA_TOOLKIT_TOOLS[0];
const EFFECT =
  'Reads the JSON you paste and returns a reshaped copy. Nothing is saved or sent.';

function runCard(overrides: Partial<React.ComponentProps<typeof DataToolkitRunCard>> = {}) {
  return (
    <DataToolkitRunCard
      tool={TOOL}
      effect={EFFECT}
      onRun={jest.fn()}
      onClose={jest.fn()}
      {...overrides}
    />
  );
}

describe('DataToolkitRunCard', () => {
  it('shows the exact effect and runs the tool', async () => {
    const onRun = jest.fn();
    const view = await render(runCard({ onRun }));

    expect(view.getByText(TOOL.name)).toBeTruthy();
    expect(view.getByText(TOOL.description)).toBeTruthy();
    expect(view.getByText(EFFECT)).toBeTruthy();
    expect(view.getByText('Read-only')).toBeTruthy();

    const run = view.getByLabelText('Run');
    expect(run.props.accessibilityState).toMatchObject({ busy: false, disabled: false });

    fireEvent.press(run);
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it('shows a busy state and blocks the action', async () => {
    const onRun = jest.fn();
    const view = await render(runCard({ state: 'busy', onRun }));

    expect(view.getByText(/Working through your data/)).toBeTruthy();

    const run = view.getByLabelText('Run');
    expect(run.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(view.getByLabelText('Close').props.accessibilityState.disabled).toBe(true);

    fireEvent.press(run);
    expect(onRun).not.toHaveBeenCalled();
  });

  it('shows the result on success and lets the person close it', async () => {
    const onClose = jest.fn();
    const view = await render(
      runCard({
        state: 'success',
        successMessage: 'Done. Here is the cleaned JSON.',
        result: '{"name":"Orbit"}',
        onClose,
      })
    );

    expect(view.getByText('Done. Here is the cleaned JSON.')).toBeTruthy();
    expect(view.getByText('{"name":"Orbit"}')).toBeTruthy();
    expect(view.queryByLabelText('Run')).toBeNull();

    fireEvent.press(view.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows an error with Retry', async () => {
    const onRetry = jest.fn();
    const onRun = jest.fn();
    const view = await render(
      runCard({
        state: 'error',
        errorMessage: 'That data could not be read.',
        onRetry,
        onRun,
      })
    );

    expect(view.getByText('That data could not be read.')).toBeTruthy();
    expect(view.getByText(EFFECT)).toBeTruthy();

    fireEvent.press(view.getByLabelText('Retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRun).not.toHaveBeenCalled();
  });

  it('has a calm empty state when no tool is open', async () => {
    const view = await render(<DataToolkitRunEmpty />);

    expect(view.getByText('Pick a data tool')).toBeTruthy();
    expect(view.getByText(/Nothing runs until you tap Run/)).toBeTruthy();
  });
});
