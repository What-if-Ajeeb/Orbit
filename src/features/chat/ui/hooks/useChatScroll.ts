import { useCallback, useEffect, useRef, useState } from 'react';
import type { FlatList, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import { isNearBottom } from '../chatViewHelpers';
import type { ChatRow } from '../AgentChatView.types';

type UseChatScrollOptions = {
  keyboardVisible: boolean;
  reducedMotion: boolean;
  rows: ChatRow[];
};

export function useChatScroll({ keyboardVisible, reducedMotion, rows }: UseChatScrollOptions) {
  const scrollRef = useRef<FlatList<ChatRow>>(null);
  const atBottomRef = useRef(true);
  const scrollFrameRef = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [userScrolledAway, setUserScrolledAway] = useState(false);

  const scrollToLatest = useCallback(() => {
    atBottomRef.current = true;
    setAtBottom(true);
    setUserScrolledAway(false);
    scrollRef.current?.scrollToEnd({ animated: !reducedMotion });
  }, [reducedMotion]);

  const scrollToMessage = useCallback(
    (messageId: number) => {
      const index = rows.findIndex((row) => row.message.id === messageId);

      if (index < 0) {
        return;
      }

      atBottomRef.current = false;
      setAtBottom(false);
      setUserScrolledAway(false);
      scrollRef.current?.scrollToIndex({ animated: true, index, viewPosition: 0.33 });
    },
    [rows]
  );

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nearBottom = isNearBottom(event);

    if (nearBottom !== atBottomRef.current) {
      atBottomRef.current = nearBottom;
      setAtBottom(nearBottom);

      if (nearBottom) {
        setUserScrolledAway(false);
      }
    }
  }, []);

  const onScrollBeginDrag = useCallback(() => {
    setUserScrolledAway(true);
  }, []);

  const handleContentSizeChange = useCallback(() => {
    if (!atBottomRef.current || scrollFrameRef.current !== null) {
      return;
    }

    // Streaming emits many content-size changes per second. Coalescing them to
    // one frame keeps the list from fighting the user's scroll.
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      if (atBottomRef.current) {
        scrollRef.current?.scrollToEnd({ animated: false });
      }
    });
  }, []);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) {
        cancelAnimationFrame(scrollFrameRef.current);
      }
    },
    []
  );

  useEffect(() => {
    // useTabletLayout already owns the single keyboard listener. Reuse its
    // state instead of registering another show listener here.
    if (keyboardVisible && atBottomRef.current) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }, [keyboardVisible]);

  return {
    atBottom,
    handleContentSizeChange,
    handleScroll,
    onScrollBeginDrag,
    scrollRef,
    scrollToLatest,
    scrollToMessage,
    showJumpToLatest: !atBottom && userScrolledAway,
  };
}
