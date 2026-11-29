import { useCallback, useEffect, useReducer, useRef, type MutableRefObject } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';

import { runAgent, type AgentResult } from '@/lib/ai/agent';
import type { LlmAttachment } from '@/lib/ai/types';
import { isAiConfigured, loadAiSettings, type AiSettings } from '@/lib/ai/settings';
import type { AgentIdentity } from '@/lib/permissions';
import type { ChatMessage, ChatStore, Conversation, ToolExecutionEvent } from '@/lib/chat';
import { toChatAttachments, toLlmAttachments } from '@/lib/chat-attachments';
import {
  cancelledTaskId,
  createStreamBatcher,
  initialChatTurnState,
  isChatTurnCancelledError,
  isTurnActive,
  mapChatError,
  turnReducer,
  type ChatTurnHistoryMode,
  type ChatTurnPayload,
  type StreamBatcher,
} from '@/lib/chat-turn';
import type { AgentTaskStatus, AgentTaskVerification } from '@/lib/agent-runtime/types';

function historyAttachments(message: ChatMessage): LlmAttachment[] {
  return (message.attachments ?? []).map((attachment) => ({
    name: attachment.name,
    kind: attachment.kind,
    mimeType: attachment.mimeType,
    data: attachment.kind === 'document' ? (attachment.textPreview ?? '') : '',
  }));
}

function describeAiMode(settings: AiSettings): string {
  if (!isAiConfigured(settings)) {
    return 'Local mode';
  }

  return settings.provider === 'ollama' && settings.mode === 'local'
    ? 'On-device AI'
    : 'Cloud AI';
}

function historySourceMessages(
  messages: ChatMessage[],
  payload: ChatTurnPayload,
  historyMode: ChatTurnHistoryMode
): ChatMessage[] {
  if (historyMode !== 'regenerate') {
    return messages;
  }

  const targetIndex =
    payload.userMessageId == null
      ? -1
      : messages.findIndex((message) => message.id === payload.userMessageId);

  if (targetIndex >= 0) {
    return messages.slice(0, targetIndex + 1);
  }

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'user') {
      return messages.slice(0, index + 1);
    }
  }

  return [];
}

export type UseChatTurnOptions = {
  db: SQLiteDatabase;
  user: { id: number; name: string } | null;
  agent: AgentIdentity;
  scopeAgentId: string;
  store: ChatStore;
  activeIdRef: MutableRefObject<number | null>;
  onConversationCreated: (conversation: Conversation) => void;
  onMessagesChanged: (messages: ChatMessage[]) => void;
  onConversationsRefreshed: () => Promise<void>;
  onSettingsLoaded: (configured: boolean, label: string) => void;
  getTurnContext: () => {
    projectId: string;
    projectLabel: string;
    creatorMode: boolean;
  };
};

export function useChatTurn({
  db,
  user,
  agent,
  scopeAgentId,
  store,
  activeIdRef,
  onConversationCreated,
  onMessagesChanged,
  onConversationsRefreshed,
  onSettingsLoaded,
  getTurnContext,
}: UseChatTurnOptions) {
  const [state, dispatch] = useReducer(turnReducer, initialChatTurnState);
  const abortRef = useRef<AbortController | null>(null);
  const streamRef = useRef('');
  const toolEventsRef = useRef<Map<string, ToolExecutionEvent>>(new Map());
  const activeTaskIdRef = useRef<string | null>(null);
  const activePayloadRef = useRef<ChatTurnPayload | null>(null);
  const batcherRef = useRef<StreamBatcher | null>(null);

  const flushStream = useCallback(() => {
    batcherRef.current?.flush();
  }, []);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      batcherRef.current?.dispose();
    },
    []
  );

  const persistMessages = useCallback(
    async (conversationId: number) => {
      onMessagesChanged(await store.listMessages(user?.id ?? 0, conversationId, 200));
      await onConversationsRefreshed();
    },
    [onConversationsRefreshed, onMessagesChanged, store, user?.id]
  );

  const run = useCallback(
    async (payload: ChatTurnPayload, persistUserMessage: boolean) => {
      if (!user || isTurnActive(state.status)) {
        return;
      }

      const historyMode: ChatTurnHistoryMode =
        payload.historyMode ??
        (!persistUserMessage && payload.userMessageId == null ? 'append' : 'existing');

      const text = payload.text.trim();

      if (!text && payload.attachments.length === 0) {
        return;
      }

      const controller = new AbortController();
      const nextPayload: ChatTurnPayload = {
        ...payload,
        text,
        attachments: [...payload.attachments],
      };

      abortRef.current = controller;
      streamRef.current = '';
      toolEventsRef.current.clear();
      activeTaskIdRef.current = null;
      activePayloadRef.current = nextPayload;
      batcherRef.current?.dispose();
      batcherRef.current = createStreamBatcher((text) => {
        streamRef.current = text;
        dispatch({ type: 'stream', text });
      });
      dispatch({ type: 'start', payload: nextPayload });

      let conversationId = activeIdRef.current;
      let userMessageId: number | null = null;

      try {
        if (conversationId === null) {
          const created = await store.createConversation(user.id, 'New chat', scopeAgentId);
          conversationId = created.id;
          activeIdRef.current = created.id;
          onConversationCreated(created);
        }

        if (persistUserMessage) {
          const savedUserMessage = await store.addMessage(
            user.id,
            conversationId,
            'user',
            text,
            [],
            [],
            {
              attachments: toChatAttachments(nextPayload.attachments),
              agentId: scopeAgentId,
            }
          );
          userMessageId = savedUserMessage.id ?? null;
          activePayloadRef.current = { ...nextPayload, userMessageId };
        }

        const storedMessages = await store.listMessages(user.id, conversationId, 200);
        onMessagesChanged(storedMessages);

        const history = historySourceMessages(storedMessages, nextPayload, historyMode)
          .filter(
            (message) => message.content.trim().length > 0 || (message.attachments?.length ?? 0) > 0
          )
          .slice(-20)
          .map((message) =>
            message.role === 'user'
              ? {
                  role: 'user' as const,
                  content: message.content,
                  attachments: historyAttachments(message),
                }
              : { role: 'assistant' as const, content: message.content }
          );

        if (historyMode === 'append' && text) {
          history.push({
            role: 'user',
            content: text,
            attachments: toLlmAttachments(nextPayload.attachments),
          });
        }

        const current = history[history.length - 1];

        if (current?.role === 'user' && nextPayload.attachments.length > 0) {
          current.attachments = toLlmAttachments(nextPayload.attachments);
        }

        const settings = await loadAiSettings();
        onSettingsLoaded(isAiConfigured(settings), describeAiMode(settings));

        const context = getTurnContext();
        const result: AgentResult = await runAgent({
          db,
          userId: user.id,
          userName: user.name,
          history,
          settings,
          conversationId,
          agent,
          projectId: context.projectId,
          projectLabel: context.projectLabel,
          creatorMode: context.creatorMode,
          signal: controller.signal,
          onTextDelta: (delta) => {
            batcherRef.current?.append(delta);
            streamRef.current = batcherRef.current?.text ?? streamRef.current + delta;
          },
          onToolEvent: (event) => {
            toolEventsRef.current.set(event.id, event);
            dispatch({ type: 'tool', events: Array.from(toolEventsRef.current.values()) });
          },
        });

        flushStream();

        const toolEvents =
          result.toolEvents.length > 0 ? result.toolEvents : Array.from(toolEventsRef.current.values());
        const turnStatus: AgentTaskStatus = result.status ?? 'needs_review';
        const turnVerification: AgentTaskVerification = result.verification ?? {
          verified: false,
          status: 'uncertain',
          reason: 'Completion could not be verified.',
          evidence: {},
        };
        const verified = turnStatus === 'completed' && turnVerification.verified;

        activeTaskIdRef.current = result.taskId;
        dispatch({
          type: 'succeeded',
          taskNotice: {
            taskId: result.taskId,
            status: turnStatus,
            hybridState: result.hybridState,
            verified,
            reason: turnVerification.reason,
          },
          clearPayload: verified,
        });

        await store.addMessage(
          user.id,
          conversationId,
          'assistant',
          result.reply,
          result.traces,
          result.artifacts,
          {
            toolEvents,
            agentId: scopeAgentId,
            agentTaskId: result.taskId,
            agentStatus: turnStatus,
            agentVerified: verified,
            verification: turnVerification,
          }
        );
        await persistMessages(conversationId);

        if (verified) {
          activePayloadRef.current = null;
        }
      } catch (error) {
        flushStream();
        const partial = streamRef.current.trim();
        const events = Array.from(toolEventsRef.current.values());
        const aborted = controller.signal.aborted;

        if (isChatTurnCancelledError(error) || aborted) {
          const taskId = cancelledTaskId(error) ?? activeTaskIdRef.current ?? 'unknown';

          dispatch({
            type: 'stopped',
            taskNotice: {
              taskId,
              status: 'cancelled',
              hybridState: events.length > 0 ? 'BLOCKED' : 'CANCELLED',
              verified: false,
              reason: 'Stopped before completion. No completion was verified.',
            },
          });

          if (conversationId !== null && partial) {
            try {
              await store.addMessage(
                user.id,
                conversationId,
                'assistant',
                partial,
                [],
                [],
                {
                  interrupted: true,
                  toolEvents: events,
                  agentId: scopeAgentId,
                  agentTaskId: taskId,
                  agentStatus: 'cancelled',
                  agentVerified: false,
                }
              );
              await persistMessages(conversationId);
            } catch (persistError) {
              console.warn('Could not save the stopped reply.', persistError);
            }
          }
        } else {
          const failure = mapChatError(error, userMessageId);
          console.warn('[chat-turn] failed', { kind: failure.kind, details: failure.details });
          dispatch({ type: 'failed', failure });

          if (conversationId !== null && partial) {
            try {
              await store.addMessage(
                user.id,
                conversationId,
                'assistant',
                partial,
                [],
                [],
                {
                  interrupted: true,
                  toolEvents: events,
                  agentId: scopeAgentId,
                  agentStatus: 'failed',
                  agentVerified: false,
                }
              );
              await persistMessages(conversationId);
            } catch (persistError) {
              console.warn('Could not save the interrupted reply.', persistError);
            }
          }
        }
      } finally {
        abortRef.current = null;
        batcherRef.current?.dispose();
        batcherRef.current = null;
        streamRef.current = '';
        toolEventsRef.current.clear();
      }
    },
    [
      activeIdRef,
      agent,
      db,
      dispatch,
      flushStream,
      getTurnContext,
      onConversationCreated,
      onMessagesChanged,
      onSettingsLoaded,
      persistMessages,
      scopeAgentId,
      state.status,
      store,
      user,
    ]
  );

  const retry = useCallback(async () => {
    const payload = activePayloadRef.current;

    if (!payload || isTurnActive(state.status)) {
      return;
    }

    await run(payload, false);
  }, [run, state.status]);

  const stop = useCallback(() => {
    if (!abortRef.current) {
      return;
    }

    flushStream();
    dispatch({ type: 'stopRequested' });
    abortRef.current.abort();
  }, [flushStream]);

  const regenerate = useCallback(
    async (payload: ChatTurnPayload) => {
      if (isTurnActive(state.status)) {
        return;
      }

      const text = payload.text.trim();

      if (!text && payload.attachments.length === 0) {
        return;
      }

      activePayloadRef.current = { ...payload, text, historyMode: 'regenerate' };
      await run(activePayloadRef.current, false);
    },
    [run, state.status]
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    batcherRef.current?.dispose();
    batcherRef.current = null;
    streamRef.current = '';
    toolEventsRef.current.clear();
    activeTaskIdRef.current = null;
    activePayloadRef.current = null;
    dispatch({ type: 'reset' });
  }, []);

  return {
    state,
    isActive: isTurnActive(state.status),
    run,
    retry,
    regenerate,
    stop,
    reset,
  };
}
