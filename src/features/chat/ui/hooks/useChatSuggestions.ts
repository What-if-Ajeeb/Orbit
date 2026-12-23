import { useMemo } from 'react';

import type { ChatMessage } from '@/engine/chat/chat';
import { suggestFollowUps } from '@/engine/chat/chat-followups';
import type { ChatTurnFailure } from '@/engine/chat/chat-turn';
import { WORKSPACE_PROJECT_ID, type ChatProjectScope } from '@/engine/chat/project-scopes';
import { shouldShowFollowUps } from '@/features/chat/ui/composerSpacing';
import { buildThreadMeta, type ThreadMeta } from '@/features/chat/ui/threadRunMeta';
import type { ContextChipData } from '@/features/chat/ui/ContextChip';

import type { ChannelChatHeader, ChatRow } from '../AgentChatView.types';
import { lastIndexWhere } from '../chatViewHelpers';
import { latestSuggestions as latestSuggestionsFor } from '../thread/chatDockModel';

type UseChatSuggestionsOptions = {
  failure: ChatTurnFailure | null;
  input: string;
  isSending: boolean;
  messages: ChatMessage[];
  keyboardVisible: boolean;
  streamedText: string;
  replaceAssistantMessageId: number | null;
  channel: ChannelChatHeader | null;
  isTaskDetail: boolean;
  selectedProject: ChatProjectScope | null;
};

export function useChatSuggestions({
  failure,
  input,
  isSending,
  messages,
  keyboardVisible,
  streamedText,
  replaceAssistantMessageId,
  channel,
  isTaskDetail,
  selectedProject,
}: UseChatSuggestionsOptions) {
  const rows = useMemo<ChatRow[]>(() => {
    // While regenerating, the reply being replaced is hidden so the streaming
    // row is the only assistant answer on screen.
    const replacingAssistantId = isSending ? replaceAssistantMessageId : null;
    const seenIds = new Set<number>();
    const visibleMessages = messages.filter((message) => {
      if (message.id === replacingAssistantId || seenIds.has(message.id)) {
        return false;
      }

      seenIds.add(message.id);
      return true;
    });

    const lastUserIndex = lastIndexWhere(
      visibleMessages,
      (message) => message.role === 'user' && !message.buddy
    );
    const lastAssistantIndex = lastIndexWhere(
      visibleMessages,
      (message) =>
        message.role === 'assistant' &&
        !message.buddy &&
        message.kind !== 'plugin_post'
    );
    const recentUserPrompts = visibleMessages
      .filter((message) => message.role === 'user' && !message.buddy)
      .slice(-4)
      .map((message) => message.content);
    const followUps =
      lastAssistantIndex >= 0 && !isSending
        ? suggestFollowUps(visibleMessages[lastAssistantIndex], recentUserPrompts)
        : [];
    const lastAssistantMessage =
      lastAssistantIndex >= 0 ? visibleMessages[lastAssistantIndex] : null;
    const statusFollowUps = lastAssistantMessage?.statusOverview?.channels.length
      ? ['Summarize my status with AI', ...followUps]
      : followUps;
    const followUpsAllowed = shouldShowFollowUps(keyboardVisible, input);

    const result: Omit<ChatRow, keyof ThreadMeta>[] = visibleMessages.map((message, index) => {
      const welcome = message.kind === 'welcome' ? message.welcome : undefined;
      // An approval card already carries its own action row; a second copy of
      // the message toolbar under it is noise (and a second Retry when the
      // failure card is the one that owns the retry).
      const hasInlineApproval = (message.toolEvents ?? []).some(
        (event) => event.toolName === 'agent_action_propose' || event.toolName === 'app_action'
      );
      const ownsFailure = failure?.userMessageId === message.id;

      return {
        message,
        failure: ownsFailure ? failure : null,
        showActions:
          !welcome &&
          message.kind !== 'plugin_post' &&
          !isSending &&
          !message.buddy &&
          !hasInlineApproval &&
          !ownsFailure &&
          (index === lastUserIndex || index === lastAssistantIndex),
        streaming: false,
        suggestions:
          welcome && followUpsAllowed
            ? welcome.starters
            : index === lastAssistantIndex && followUpsAllowed
              ? statusFollowUps
              : [],
      };
    });

    if (isSending && streamedText.trim()) {
      result.push({
        message: {
          id: -1,
          role: 'assistant',
          content: streamedText,
          traces: [],
          artifacts: [],
          createdAt: 0,
        },
        failure: null,
        showActions: false,
        streaming: true,
        suggestions: [],
      });
    }

    const meta = buildThreadMeta(result.map((row) => row.message));

    return result.map((row, index) => ({ ...row, ...meta[index] }));
  }, [
    failure,
    input,
    isSending,
    messages,
    keyboardVisible,
    replaceAssistantMessageId,
    streamedText,
  ]);

  const contextChip = useMemo<ContextChipData | null>(() => {
    if (isTaskDetail) return null;
    if (channel) return { icon: 'chatbubbles-outline', label: channel.name };
    return selectedProject && selectedProject.id !== WORKSPACE_PROJECT_ID
      ? { icon: 'folder-outline', label: selectedProject.label }
      : null;
  }, [channel, isTaskDetail, selectedProject]);

  const latestSuggestions = latestSuggestionsFor(rows);

  return { contextChip, latestSuggestions, rows };
}
