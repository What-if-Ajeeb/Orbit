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

function Thrower({ value }: { value: unknown }): never {
  throw value;
}

async function renderBoundary(value: unknown) {
  return render(
    <FatalErrorBoundary>
      <Thrower value={value} />
    </FatalErrorBoundary>
  );
}

describe('FatalErrorScreen', () => {
  afterEach(() => {
    clearDiagnosticReport();
    jest.restoreAllMocks();
  });

  it('renders nothing when there is no error evidence', async () => {
    const view = await render(<FatalErrorScreen />);

    expect(view.toJSON()).toBeNull();
  });

  it('shows a thrown Error on the first screen render with both buttons', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = await renderBoundary(new Error('Child exploded'));

    expect(view.getAllByText(/Child exploded/).length).toBeGreaterThan(0);
    expect(view.getByText('Copy details')).toBeTruthy();
    expect(view.getByText('Try again')).toBeTruthy();
  });

  it.each([
    [undefined, /Thrown value: undefined/],
    ['plain string', /plain string/],
    [{ code: 42 }, /Thrown object/],
  ])('describes a non-Error throw (%s)', async (value, expected) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = await renderBoundary(value);

    expect(view.getAllByText(expected).length).toBeGreaterThan(0);
  });

  it('picks up a report published before the screen mounts', async () => {
    reportDiagnostic('Startup phase', new Error('Published before mount'));

    const view = await render(<FatalErrorScreen onRetry={jest.fn()} />);

    expect(view.getAllByText(/Published before mount/).length).toBeGreaterThan(0);
    expect(view.getByText('Try again')).toBeTruthy();
  });

  it('shows captured early-startup errors when no report exists', async () => {
    recordEarlyStartupError(new Error('Early boom'));

    const view = await render(<FatalErrorScreen onRetry={jest.fn()} />);

    expect(view.getAllByText(/Early boom/).length).toBeGreaterThan(0);
    expect(view.getByText(/Captured early errors: [1-9]/)).toBeTruthy();
  });

  it('copies redacted details and keeps the provider-free fallback', async () => {
    const onRetry = jest.fn();
    const view = await render(
      <FatalErrorScreen
        hasError
        error={new Error('Boom with sk-abcdefghijklmnop')}
        onRetry={onRetry}
      />
    );

    fireEvent.press(view.getByText('Try again'));
    expect(onRetry).toHaveBeenCalledTimes(1);

    fireEvent.press(view.getByText('Copy details'));
    expect(mockClipboard).toHaveBeenCalledTimes(1);
    expect(String(mockClipboard.mock.calls[0][0])).not.toContain('sk-abcdefghijklmnop');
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
