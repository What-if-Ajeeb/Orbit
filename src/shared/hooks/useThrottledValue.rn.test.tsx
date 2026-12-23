import { act, renderHook } from '@testing-library/react-native';

import { useThrottledValue } from './useThrottledValue';

const INTERVAL = 1500;

function renderThrottled(initial = 'a') {
  return renderHook(
    ({ value }: { value: string }) => useThrottledValue(value, INTERVAL),
    { initialProps: { value: initial } }
  );
}

describe('useThrottledValue', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(0);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('publishes the first change, then at most once per interval with the latest value', async () => {
    const { result, rerender } = await renderThrottled();

    expect(result.current).toBe('a');

    await act(async () => {
      rerender({ value: 'b' });
    });
    await act(async () => {
      rerender({ value: 'c' });
    });

    expect(result.current).toBe('b');

    await act(async () => {
      jest.advanceTimersByTime(INTERVAL);
    });

    expect(result.current).toBe('c');

    await act(async () => {
      rerender({ value: 'd' });
    });
    expect(result.current).toBe('c');

    await act(async () => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(result.current).toBe('d');
  });

  it('publishes immediately once a full interval has passed', async () => {
    const { result, rerender } = await renderThrottled();

    await act(async () => {
      jest.advanceTimersByTime(INTERVAL);
    });
    await act(async () => {
      rerender({ value: 'b' });
    });

    expect(result.current).toBe('b');
  });

  it('never publishes more than one value per interval during a fast stream', async () => {
    const values: string[] = [];
    const { result, rerender } = await renderThrottled();

    for (let tick = 0; tick < 30; tick += 1) {
      await act(async () => {
        rerender({ value: `step-${tick}` });
        jest.advanceTimersByTime(100);
      });

      if (!values.includes(result.current)) {
        values.push(result.current);
      }
    }

    // 3 s of stream: initial value, an immediate first change, then one per
    // 1.5 s window.
    expect(values.length).toBeLessThanOrEqual(4);

    await act(async () => {
      jest.advanceTimersByTime(INTERVAL);
    });
    expect(result.current).toBe('step-29');
  });
});
