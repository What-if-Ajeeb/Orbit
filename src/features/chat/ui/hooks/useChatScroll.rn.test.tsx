import { act, renderHook } from '@testing-library/react-native';

import { useChatScroll } from './useChatScroll';

const OPTIONS = { keyboardVisible: false, reducedMotion: false, rows: [] };

function attachList(scrollRef: { current: unknown }) {
  const scrollToEnd = jest.fn();
  (scrollRef as { current: unknown }).current = { scrollToEnd } as never;
  return scrollToEnd;
}

describe('useChatScroll scroll to latest', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('corrects an overshooting jump once layout settles', async () => {
    const { result } = await renderHook(() => useChatScroll(OPTIONS));
    const scrollToEnd = attachList(result.current.scrollRef);
    jest.useFakeTimers();

    await act(async () => {
      result.current.scrollToLatest();
    });

    expect(scrollToEnd).toHaveBeenNthCalledWith(1, { animated: true });

    await act(async () => {
      jest.advanceTimersByTime(250);
    });

    expect(scrollToEnd).toHaveBeenCalledTimes(2);
    expect(scrollToEnd).toHaveBeenLastCalledWith({ animated: false });
  });

  it('coalesces repeated jumps into one correction', async () => {
    const { result } = await renderHook(() => useChatScroll(OPTIONS));
    const scrollToEnd = attachList(result.current.scrollRef);
    jest.useFakeTimers();

    await act(async () => {
      result.current.scrollToLatest();
      result.current.scrollToLatest();
    });
    await act(async () => {
      jest.advanceTimersByTime(250);
    });

    expect(scrollToEnd).toHaveBeenCalledTimes(3);
  });

  it('cancels the correction when the screen unmounts', async () => {
    const { result, unmount } = await renderHook(() => useChatScroll(OPTIONS));
    const scrollToEnd = attachList(result.current.scrollRef);
    jest.useFakeTimers();

    await act(async () => {
      result.current.scrollToLatest();
    });
    await unmount();
    await act(async () => {
      jest.advanceTimersByTime(250);
    });

    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });
});
