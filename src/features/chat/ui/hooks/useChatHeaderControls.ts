import { useCallback, useEffect, useRef } from 'react';

import type { Conversation } from '@/engine/chat/chat';
import type { TaskDetailHeaderInfo } from '@/features/chat/ui/AgentChatView.types';

type Router = { back: () => void };

/**
 * Stable controls for the conversation bar. The callbacks keep their identity
 * across streaming renders so the memoized bar and switcher stay still; the
 * latest conversation handler is read through a ref.
 */
export function useChatHeaderControls({
  detail,
  openChatMenu,
  openSidebar,
  openSwitcher,
  router,
  selectConversation,
  setDetailMenuVisible,
}: {
  detail: TaskDetailHeaderInfo | null;
  openChatMenu: () => void;
  openSidebar: () => void;
  openSwitcher: () => void;
  router: Router;
  selectConversation: (conversation: Conversation) => Promise<void>;
  setDetailMenuVisible: (visible: boolean) => void;
}) {
  const selectConversationRef = useRef(selectConversation);

  useEffect(() => {
    selectConversationRef.current = selectConversation;
  }, [selectConversation]);

  const onLeftPress = useCallback(() => {
    if (detail) {
      (detail.onBack ?? router.back)();
      return;
    }

    openSidebar();
  }, [detail, openSidebar, router]);

  const onPress = useCallback(() => {
    if (detail) {
      setDetailMenuVisible(true);
      return;
    }

    openSwitcher();
  }, [detail, openSwitcher, setDetailMenuVisible]);

  const onMore = useCallback(() => {
    if (detail) {
      setDetailMenuVisible(true);
      return;
    }

    openChatMenu();
  }, [detail, openChatMenu, setDetailMenuVisible]);

  const onSelectConversation = useCallback((conversation: Conversation) => {
    void selectConversationRef.current(conversation);
  }, []);

  return { onLeftPress, onMore, onPress, onSelectConversation };
}
