import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import {
  clearDiagnosticReport,
  reportDiagnostic,
} from '@/platform/observability/diagnostics';
import {
  getEarlyStartupErrors,
  recordEarlyStartupError,
} from '@/platform/observability/early-startup-errors';

import { FatalErrorBoundary } from './FatalErrorBoundary';
import { FatalErrorScreen } from './FatalErrorScreen';

jest.setTimeout(30_000);

const mockClipboard = jest.fn(async () => undefined);

jest.mock('expo-clipboard', () => ({
  setStringAsync: (...args: unknown[]) => mockClipboard(...args),
}));

jest.mock('expo-constants', () => ({ expoConfig: { version: '1.10.7' } }));

describe('FatalErrorScreen', () => {
  afterEach(() => {
    clearDiagnosticReport();
    jest.restoreAllMocks();
  });

  it('renders with no providers and shows the real error plus both buttons', async () => {
    const onRetry = jest.fn();
    reportDiagnostic(
      'Startup phase',
      new Error('Boom with sk-abcdefghijklmnop'),
      'at Child\nat Parent'
    );

    const view = await render(<FatalErrorScreen onRetry={onRetry} />);

    expect(view.getByText('Orbit could not finish starting')).toBeTruthy();
    expect(view.getByText('Startup phase')).toBeTruthy();
    expect(view.getAllByText(/Boom with/).length).toBeGreaterThan(0);
    expect(view.getByText(/at Child/)).toBeTruthy();
    expect(view.getByText(/at Parent/)).toBeTruthy();
    expect(view.getByText('Orbit 1.10.7')).toBeTruthy();
    expect(view.getByText('Copy details')).toBeTruthy();
    expect(view.getByText('Try again')).toBeTruthy();

    fireEvent.press(view.getByText('Try again'));
    expect(onRetry).toHaveBeenCalledTimes(1);

    fireEvent.press(view.getByText('Copy details'));
    expect(mockClipboard).toHaveBeenCalledTimes(1);
    expect(String(mockClipboard.mock.calls[0][0])).not.toContain('sk-abcdefghijklmnop');
  });

  it('derives the failed boundary state', () => {
    expect(FatalErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });
  });

  it('caps the early-startup error store', () => {
    for (let index = 0; index < 25; index += 1) {
      recordEarlyStartupError(new Error(`stored-${index}`));
    }

    const stored = getEarlyStartupErrors();
    expect(stored.length).toBeLessThanOrEqual(20);
    expect(stored[stored.length - 1]?.message).toBe('stored-24');
  });
});
