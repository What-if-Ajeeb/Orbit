import { useCallback, type ReactNode, type RefObject } from 'react';
import {
  FlatList,
  Platform,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import type { AgentTask } from '@/engine/agent-runtime/types';
import type { ChatMessage } from '@/engine/chat/chat';
import type { ChatTurnFailure } from '@/engine/chat/chat-turn';
import type { ToolExecutionEvent } from '@/engine/chat/chat-store';
import type { AgentIdentity } from '@/engine/permissions/index';
import { ChatEmptyState } from '@/features/chat/ui/ChatEmptyState';
import type { ContextChipData } from '@/features/chat/ui/ContextChip';
import { ContextChip } from '@/features/chat/ui/ContextChip';

import type { ChannelChatHeader, ChatRow } from '../AgentChatView.types';
import { ChatListFooter } from './ChatListFooter';
import { ChatListRow } from './ChatListRow';
import { JumpToLatest } from './JumpToLatest';

type ChatListProps = {
  rows: ChatRow[];
  contextChip: ContextChipData | null;
  failure: ChatTurnFailure | null;
  isGenerating: boolean;
  liveToolEvents: ToolExecutionEvent[];
  streamedText: string;
  retryMessage: () => void;
  detailTask: AgentTask | null;
  editMessage: (message: ChatMessage) => void;
  isTaskDetail: boolean;
  mountedAt: number;
  reducedMotion: boolean;
  regenerateMessage: () => void;
  setFeedback: (message: ChatMessage, feedback: 'like' | 'dislike') => void;
  startFromSuggestion: (prompt: string) => void;
  agent: AgentIdentity;
  channel: ChannelChatHeader | null;
  loading: boolean;
  loadingEmpty: ReactNode;
  scrollRef: RefObject<FlatList<ChatRow> | null>;
  atBottom: boolean;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  onContentSizeChange: () => void;
  scrollToLatest: () => void;
  listStyle: StyleProp<ViewStyle>;
  contentContainerStyle: StyleProp<ViewStyle>;
};

export function ChatList({
  rows,
  contextChip,
  failure,
  isGenerating,
  liveToolEvents,
  streamedText,
  retryMessage,
  detailTask,
  editMessage,
  isTaskDetail,
  mountedAt,
  reducedMotion,
  regenerateMessage,
  setFeedback,
  startFromSuggestion,
  agent,
  channel,
  loading,
  loadingEmpty,
  scrollRef,
  atBottom,
  onScroll,
  onContentSizeChange,
  scrollToLatest,
  listStyle,
  contentContainerStyle,
}: ChatListProps) {
  const keyExtractor = useCallback(
    (item: ChatRow) => `${item.streaming ? 'stream' : item.message.role}-${item.message.id}`,
    []
  );

  const renderChatRow = useCallback(
    ({ item }: ListRenderItemInfo<ChatRow>) => {
      const isNew =
        !reducedMotion && (item.streaming || item.message.createdAt >= mountedAt);

      return (
        <ChatListRow
          item={item}
          structured={isTaskDetail}
          task={detailTask}
          animateIn={isNew}
          onRetry={retryMessage}
          onEdit={editMessage}
          onRegenerate={regenerateMessage}
          onFeedback={setFeedback}
          onSuggestion={startFromSuggestion}
        />
      );
    },
    [
      detailTask,
      editMessage,
      isTaskDetail,
      mountedAt,
      reducedMotion,
      regenerateMessage,
      retryMessage,
      setFeedback,
      startFromSuggestion,
    ]
  );

  const renderListFooter = useCallback(
    () => (
      <ChatListFooter
        failure={failure}
        isGenerating={isGenerating}
        streamedText={streamedText}
        toolName={liveToolEvents[liveToolEvents.length - 1]?.toolName}
        onRetry={retryMessage}
      />
    ),
    [failure, isGenerating, liveToolEvents, retryMessage, streamedText]
  );

  const renderListEmpty = useCallback(() => {
    if (loading) {
      return loadingEmpty;
    }

    if (channel) {
      return (
        <ChatEmptyState
          title={`# ${channel.name}`}
          description={
            channel.pluginName
              ? `${channel.pluginName} gives this channel its context. Ask anything to start the conversation.`
              : 'This channel keeps one conversation. Ask anything to get started.'
          }
          iconName="chatbubbles-outline"
          showSuggestions={false}
          onSuggestion={startFromSuggestion}
        />
      );
    }

    return (
      <ChatEmptyState
        title={isTaskDetail ? 'No conversation for this task yet' : `Chat with ${agent.name}`}
        description={
          isTaskDetail
            ? 'This task has no linked conversation. Its recorded status is shown in the header.'
            : agent.description
        }
        iconName={isTaskDetail ? 'document-text-outline' : undefined}
        showSuggestions={!isTaskDetail}
        onSuggestion={startFromSuggestion}
      />
    );
  }, [
    agent.description,
    agent.name,
    channel,
    isTaskDetail,
    loading,
    loadingEmpty,
    startFromSuggestion,
  ]);

  return (
    <>
      <FlatList
        ref={scrollRef}
        testID="chat-message-list"
        data={rows}
        renderItem={renderChatRow}
        keyExtractor={keyExtractor}
        ListEmptyComponent={renderListEmpty}
        ListHeaderComponent={
          rows.length > 0 && contextChip ? <ContextChip chip={contextChip} /> : undefined
        }
        ListFooterComponent={renderListFooter}
        style={listStyle}
        contentContainerStyle={contentContainerStyle}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onContentSizeChange={onContentSizeChange}
      />
      {!atBottom && rows.length > 0 ? <JumpToLatest onPress={scrollToLatest} /> : null}
    </>
  );
}
