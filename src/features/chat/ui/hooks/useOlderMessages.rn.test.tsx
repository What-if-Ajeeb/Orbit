import { act, renderHook } from '@testing-library/react-native';

import { MESSAGE_PAGE_SIZE } from '@/features/chat/hooks/useConversationState';

import { useOlderMessages } from './useOlderMessages';

describe('useOlderMessages', () => {
  it('waits until the thread has rows before requesting older pages', async () => {
    const onLoadOlderMessages = jest.fn(async () => MESSAGE_PAGE_SIZE);
    const { result, rerender } = await renderHook(
      (props: {
        conversationId: number | null;
        enabled: boolean;
        loading: boolean;
      }) =>
        useOlderMessages({
          ...props,
          onLoadOlderMessages,
        }),
      {
        initialProps: { conversationId: 3, enabled: false, loading: true },
      }
    );

    // The FlatList can report start-reached while the skeleton is showing.
    await act(async () => {
      await result.current.loadOlder();
    });
    expect(onLoadOlderMessages).not.toHaveBeenCalled();

    await rerender({ conversationId: 3, enabled: true, loading: false });
    await act(async () => {
      await result.current.loadOlder();
    });
    expect(onLoadOlderMessages).toHaveBeenCalledTimes(1);
  });

  it('keeps pagination open after a skipped controller call', async () => {
    const onLoadOlderMessages = jest
      .fn<Promise<number | null>, []>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(MESSAGE_PAGE_SIZE)
      .mockResolvedValueOnce(0);
    const { result } = await renderHook(() =>
      useOlderMessages({
        conversationId: 3,
        enabled: true,
        loading: false,
        onLoadOlderMessages,
      })
    );

    await act(async () => {
      await result.current.loadOlder();
    });
    expect(result.current.loadingOlder).toBe(false);

    await act(async () => {
      await result.current.loadOlder();
    });
    expect(onLoadOlderMessages).toHaveBeenCalledTimes(2);

    await act(async () => {
      await result.current.loadOlder();
    });
    expect(onLoadOlderMessages).toHaveBeenCalledTimes(3);

    await act(async () => {
      await result.current.loadOlder();
    });
    expect(onLoadOlderMessages).toHaveBeenCalledTimes(3);
  });
});
