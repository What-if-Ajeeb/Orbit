import { memo, useMemo } from 'react';

import type { ChatActivity } from '../topbar/activitySelector';
import type { ChatHeaderStatus } from '../topbar/chatHeaderModel';
import { ChatTopBar } from '../topbar/ChatTopBar';
import type { ChannelChatHeader, TaskDetailHeaderInfo } from '../AgentChatView.types';
import { chatHeaderFor } from './chatHeaderFor';

export type ChatHeaderProps = {
  activeTitle: string;
  activity: ChatActivity;
  agentName: string;
  aiLabel: string;
  bindingName: string | null;
  channel: ChannelChatHeader | null;
  detail: TaskDetailHeaderInfo | null;
  friendlyStep: string | null;
  leftLabel?: string;
  moreLabel?: string;
  onLeftPress: () => void;
  onMore: () => void;
  onPress: () => void;
  pillAccessibilityLabel?: string;
  status: ChatHeaderStatus;
  unreadElsewhere: boolean;
};

/**
 * Memoized conversation bar. Every prop is a primitive or a selector-owned
 * object, so a token-by-token stream in the thread cannot repaint it.
 */
export const ChatHeader = memo(function ChatHeader({
  activeTitle,
  activity,
  agentName,
  aiLabel,
  bindingName,
  channel,
  detail,
  friendlyStep,
  leftLabel,
  moreLabel,
  onLeftPress,
  onMore,
  onPress,
  pillAccessibilityLabel,
  status,
  unreadElsewhere,
}: ChatHeaderProps) {
  const model = useMemo(
    () =>
      chatHeaderFor({
        activeTitle,
        agentName,
        aiLabel,
        bindingName,
        channel,
        detail,
        friendlyStep,
        needsInputElsewhere: activity.needsInputElsewhere,
        runningElsewhere: activity.runningElsewhere,
        status,
        unreadElsewhere,
      }),
    [
      activeTitle,
      activity,
      agentName,
      aiLabel,
      bindingName,
      channel,
      detail,
      friendlyStep,
      status,
      unreadElsewhere,
    ]
  );

  return (
    <ChatTopBar
      model={model}
      leftLabel={leftLabel}
      moreLabel={moreLabel}
      pillAccessibilityLabel={pillAccessibilityLabel}
      onLeftPress={onLeftPress}
      onPress={onPress}
      onMore={onMore}
    />
  );
});
