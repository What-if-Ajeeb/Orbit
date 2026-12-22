import { memo } from 'react';
import { View } from 'react-native';

import type { ChatTurnFailure } from '@/engine/chat/chat-turn';
import type { ToolExecutionEvent } from '@/engine/chat/chat-store';
import { ThinkingIndicator } from '@/features/chat/ui/ThinkingIndicator';
import { TurnFailure } from '@/features/chat/ui/TurnFailure';
import { friendlyStepLabel } from '@/features/chat/ui/friendly-step';

type ChatListFooterProps = {
  failure: ChatTurnFailure | null;
  isGenerating: boolean;
  streamedText: string;
  toolEvent?: ToolExecutionEvent | null;
  onRetry: () => void;
};

export const ChatListFooter = memo(function ChatListFooter({
  failure,
  isGenerating,
  streamedText,
  toolEvent = null,
  onRetry,
}: ChatListFooterProps) {
  return (
    <>
      {failure && failure.userMessageId === null ? (
        <TurnFailure failure={failure} onRetry={onRetry} />
      ) : null}
      {isGenerating && !streamedText ? (
        <View accessibilityLiveRegion="polite">
          <ThinkingIndicator
            label={
              toolEvent?.skill
                ? `Using “${toolEvent.skill.name}”`
                : friendlyStepLabel(toolEvent?.toolName)
            }
          />
        </View>
      ) : null}
    </>
  );
});
