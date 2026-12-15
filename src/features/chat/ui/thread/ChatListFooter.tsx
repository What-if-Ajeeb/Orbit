import { memo } from 'react';
import { View } from 'react-native';

import type { ChatTurnFailure } from '@/engine/chat/chat-turn';
import { ThinkingIndicator } from '@/features/chat/ui/ThinkingIndicator';
import { TurnFailure } from '@/features/chat/ui/TurnFailure';
import { friendlyStepLabel } from '@/features/chat/ui/friendly-step';

type ChatListFooterProps = {
  failure: ChatTurnFailure | null;
  isGenerating: boolean;
  streamedText: string;
  toolName?: string | null;
  onRetry: () => void;
};

export const ChatListFooter = memo(function ChatListFooter({
  failure,
  isGenerating,
  streamedText,
  toolName = null,
  onRetry,
}: ChatListFooterProps) {
  return (
    <>
      {failure && failure.userMessageId === null ? (
        <TurnFailure failure={failure} onRetry={onRetry} />
      ) : null}
      {isGenerating && !streamedText ? (
        <View accessibilityLiveRegion="polite">
          <ThinkingIndicator label={friendlyStepLabel(toolName)} />
        </View>
      ) : null}
    </>
  );
});
