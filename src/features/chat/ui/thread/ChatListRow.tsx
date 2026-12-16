import { memo, useState } from 'react';
import { Animated } from 'react-native';

import { ChatBubble } from '@/features/chat/ui/ChatBubble';
import { FollowUpSuggestions } from '@/features/chat/ui/FollowUpSuggestions';
import { MessageActions } from '@/features/chat/ui/MessageActions';
import { MessageTimeSeparator } from '@/features/chat/ui/MessageTimeSeparator';
import { TurnFailure } from '@/features/chat/ui/TurnFailure';
import { useEntrance } from '@/shared/hooks/useMotion';
import { useStyles } from '@/shared/theme/context';

import type { ChatListRowProps } from '../AgentChatView.types';
import { BuddyReplyHeader } from './BuddyReplyHeader';
import { makeChatRowStyles } from './chatRowStyles';
import { MessageBlock } from './MessageBlock';

export const ChatListRow = memo(function ChatListRow({
  item,
  structured,
  task,
  animateIn = false,
  onRetry,
  onEdit,
  onRegenerate,
  onFeedback,
  onSuggestion,
}: ChatListRowProps) {
  const styles = useStyles(makeChatRowStyles);
  const [animateOnMount] = useState(animateIn);
  const entrance = useEntrance({ enabled: animateOnMount, offsetY: 6, duration: 180 });
  const showFollowUps =
    !structured &&
    !item.streaming &&
    item.message.role === 'assistant' &&
    item.suggestions.length > 0 &&
    (item.message.kind === 'welcome' || item.showActions);

  return (
    <Animated.View style={[styles.row, entrance]}>
      <MessageBlock
        runPosition={item.runPosition}
        leading={
          <>
            {item.showTimeSeparator ? (
              <MessageTimeSeparator createdAt={item.message.createdAt} />
            ) : null}
            {item.message.buddy ? <BuddyReplyHeader buddy={item.message.buddy} /> : null}
          </>
        }
        body={
          <ChatBubble
            message={item.message}
            runPosition={item.runPosition}
            streaming={item.streaming}
            structured={structured}
            task={task}
          />
        }
        cards={
          item.failure ? <TurnFailure failure={item.failure} onRetry={onRetry} /> : null
        }
        actions={
          item.showActions && !item.streaming ? (
            <MessageActions
              compact={item.message.role === 'assistant'}
              message={item.message}
              onEdit={item.message.role === 'user' ? () => onEdit(item.message) : undefined}
              onRegenerate={item.message.role === 'assistant' ? onRegenerate : undefined}
              onFeedback={
                item.message.role === 'assistant'
                  ? (feedback) => onFeedback(item.message, feedback)
                  : undefined
              }
            />
          ) : null
        }
        followUps={
          showFollowUps ? (
            <FollowUpSuggestions suggestions={item.suggestions} onSuggestion={onSuggestion} />
          ) : null
        }
      />
    </Animated.View>
  );
}, (previous, next) => {
  return (
    previous.item.message === next.item.message &&
    previous.item.failure === next.item.failure &&
    previous.item.showActions === next.item.showActions &&
    previous.item.streaming === next.item.streaming &&
    previous.item.runPosition === next.item.runPosition &&
    previous.item.showTimeSeparator === next.item.showTimeSeparator &&
    previous.item.suggestions === next.item.suggestions &&
    previous.animateIn === next.animateIn &&
    previous.structured === next.structured &&
    previous.task === next.task &&
    previous.onRetry === next.onRetry &&
    previous.onEdit === next.onEdit &&
    previous.onRegenerate === next.onRegenerate &&
    previous.onFeedback === next.onFeedback &&
    previous.onSuggestion === next.onSuggestion
  );
});
