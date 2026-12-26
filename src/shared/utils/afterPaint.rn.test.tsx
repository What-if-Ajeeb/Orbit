import { scheduleAfterPaint } from './afterPaint';

describe('scheduleAfterPaint', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('runs the task after paint frames and the requested delay', () => {
    const task = jest.fn();

    scheduleAfterPaint(task, 50);

    expect(task).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('cancels queued work before it runs', () => {
    const task = jest.fn();
    const cancel = scheduleAfterPaint(task, 50);

    cancel();
    jest.advanceTimersByTime(1000);

    expect(task).not.toHaveBeenCalled();
  });
});
