import { useCallback, useEffect, useReducer, useRef, type MutableRefObject } from 'react';
import type { SQLiteDatabase } from 'expo-sqlite';
import * as Crypto from 'expo-crypto';

import { runAgent, type AgentResult } from '@/engine/ai/agent';
import { userContentWithAttachmentFallback } from '@/engine/ai/attachment-content';
import type { LlmAttachment } from '@/engine/ai/types';
import { isAiConfigured, loadAiSettings, type AiSettings } from '@/engine/ai/settings';
import { shareArtifactFile } from '@/engine/artifacts/export';
import {
  publishAssistantFinished,
  publishBuddyError,
} from '@/engine/buddy/event-sources';
import {
  dropHeldTaskCompletions,
  holdTaskCompletions,
  releaseTaskCompletions,
} from '@/engine/buddy/events';
import type { AgentIdentity } from '@/engine/permissions/index';
import type { ChatMessage, ChatMessageMeta, ChatStore, Conversation, ToolExecutionEvent } from '@/engine/chat/chat';
import { toChatAttachments, toLlmAttachments } from '@/engine/chat/chat-attachments';
import type { MainChannelIndexEntry } from '@/engine/channels/prompt';
import { getChannelStore } from '@/engine/channels/store';
import { maybeBuildAiChannelDigest } from '@/engine/channels/digest-ai';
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
  type TaskNotice,
} from '@/engine/chat/chat-turn';
import type { AgentTaskStatus, AgentTaskVerification } from '@/engine/agent-runtime/types';
import { expectsReplyFromReply } from '@/engine/monitoring/expects-reply';

const CONTEXT_MESSAGE_LIMIT = 20;
const CONTEXT_LOAD_LIMIT = 60;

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

type PendingAssistantSave = {
  userId: number;
  conversationId: number;
  content: string;
  traces: string[];
  artifacts: ChatMessage['artifacts'];
  meta: Parameters<ChatStore['addMessage']>[6];
  taskNotice: TaskNotice;
  /** Replaces the interrupted row saved for this turn instead of appending. */
  replaceAssistantMessageId?: number | null;
};

export type UseChatTurnOptions = {
  db: SQLiteDatabase;
  user: { id: number; name: string } | null;
  agent: AgentIdentity;
  scopeAgentId: string;
  /** Bound channel for channel chats; its digest refreshes when a turn ends. */
  channelId?: string | null;
  store: ChatStore;
  activeIdRef: MutableRefObject<number | null>;
  onConversationCreated: (conversation: Conversation) => void;
  onMessagesChanged: (messages: ChatMessage[]) => void;
  onConversationsRefreshed: () => Promise<void>;
  onSettingsLoaded: (configured: boolean, label: string) => void;
  getTurnContext: (text: string) => {
    projectId: string;
    projectLabel: string;
    creatorMode: boolean;
    channelPurpose: string | null;
mainChannelIndex: readonly MainChannelIndexEntry[] | null;
    channelPluginId: string | null;
    onlyBoundPluginTools: boolean;
    mentionedPlugins: { id: string; name: string; callable?: boolean }[];
    pluginContextNotes: string[];
  };
};

export function useChatTurn({
  db,
  user,
  agent,
  scopeAgentId,
  channelId = null,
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
  // Render state can lag a double tap; this ref closes that gap synchronously.
  const runningRef = useRef(false);
  const streamRef = useRef('');
  const toolEventsRef = useRef<Map<string, ToolExecutionEvent>>(new Map());
  const activeTaskIdRef = useRef<string | null>(null);
  const activePayloadRef = useRef<ChatTurnPayload | null>(null);
  const pendingSaveRef = useRef<PendingAssistantSave | null>(null);
  const completionHoldRef = useRef(false);
  const batcherRef = useRef<StreamBatcher | null>(null);

  const flushStream = useCallback(() => {
    batcherRef.current?.flush();
  }, []);

  useEffect(
    () => () => {
      if (completionHoldRef.current) {
        releaseTaskCompletions({ drop: true });
        completionHoldRef.current = false;
      }
      abortRef.current?.abort();
      batcherRef.current?.dispose();
    },
    []
  );

  const applyMessages = useCallback(
    (conversationId: number, messages: ChatMessage[]) => {
      if (activeIdRef.current === conversationId) {
        onMessagesChanged(messages);
      }
    },
    [activeIdRef, onMessagesChanged]
  );

  const persistMessages = useCallback(
    async (conversationId: number) => {
      if (activeIdRef.current !== conversationId) {
        return;
      }

      const messages = await store.listMessages(user?.id ?? 0, conversationId, 200);
      applyMessages(conversationId, messages);
      await onConversationsRefreshed();
    },
    [activeIdRef, applyMessages, onConversationsRefreshed, store, user?.id]
  );

  /** Storage-only retry: the generated reply is never given back to the model. */
  const saveAssistant = useCallback(
    async (pending: PendingAssistantSave, attempts = 3) => {
      let lastError: unknown = null;

      for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
          let saved = pending.replaceAssistantMessageId == null
            ? null
            : await store.updateMessage(
                pending.userId,
                pending.conversationId,
                pending.replaceAssistantMessageId,
                pending.content,
                pending.traces,
                pending.artifacts,
                pending.meta
              );

          // The target row may have been deleted while the retry was pending.
          saved ??= await store.addMessage(
            pending.userId,
            pending.conversationId,
            'assistant',
            pending.content,
            pending.traces,
            pending.artifacts,
            pending.meta
          );

          try {
            await persistMessages(pending.conversationId);
          } catch (refreshError) {
            // The reply is durable; a failed list refresh must not duplicate it.
            console.warn('Chat list refresh failed after saving.', refreshError);
          }
          return saved;
        } catch (error) {
          lastError = error;
          if (attempt < attempts - 1) {
            await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
          }
        }
      }

      throw lastError ?? new Error('The reply could not be saved.');
    },
    [persistMessages, store]
  );

  const run = useCallback(
    async (payload: ChatTurnPayload, persistUserMessage: boolean) => {
      if (!user || runningRef.current || isTurnActive(state.status)) {
        return;
      }

      const historyMode: ChatTurnHistoryMode =
        payload.historyMode ??
        (!persistUserMessage && payload.userMessageId == null ? 'append' : 'existing');

      const text = payload.text.trim();

      if (!text && payload.attachments.length === 0) {
        return;
      }

      runningRef.current = true;
      const controller = new AbortController();
      const turnKey = Crypto.randomUUID();
      let terminalPublished = false;
      const publishTerminal = (
        outcome: 'done' | 'stopped' | 'failed',
        errorKind?: 'provider' | 'tool' | 'turn' | 'save'
      ) => {
        if (terminalPublished) return;
        terminalPublished = true;
        try {
          publishAssistantFinished({
            userId: user.id,
            turnKey,
            taskId: activeTaskIdRef.current ?? undefined,
            outcome,
            hadTools: toolEventsRef.current.size > 0,
          });
          if (errorKind) {
            publishBuddyError({
              userId: user.id,
              occurrenceId: turnKey,
              errorKind,
              taskId: activeTaskIdRef.current ?? undefined,
            });
          }
        } catch (error) {
          console.warn('Buddy turn observation failed', error);
        }
      };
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
      pendingSaveRef.current = null;

      // A previous save failure keeps its completion held for inline retry; a
      // brand-new turn abandons it so stale Buddy reactions cannot be replayed.
      if (completionHoldRef.current) {
        dropHeldTaskCompletions();
        releaseTaskCompletions({ drop: true });
        completionHoldRef.current = false;
      }
      holdTaskCompletions();
      completionHoldRef.current = true;
      let keepCompletionHold = false;
      batcherRef.current?.dispose();
      batcherRef.current = createStreamBatcher((text) => {
        streamRef.current = text;
        dispatch({ type: 'stream', text });
      });
      dispatch({ type: 'start', payload: nextPayload });

      let conversationId = activeIdRef.current;
      let userMessageId: number | null = null;

      // A retried turn already owns an interrupted assistant row. Update it in
      // place so stopping again cannot append a second copy of the reply.
      const saveInterruptedReply = async (
        targetConversationId: number,
        content: string,
        meta: ChatMessageMeta
      ) => {
        const replaceId = activePayloadRef.current?.replaceAssistantMessageId ?? null;

        if (replaceId != null) {
          const updated = await store.updateMessage(
            user.id,
            targetConversationId,
            replaceId,
            content,
            [],
            [],
            meta
          );

          if (updated) {
            return updated;
          }
        }

        return store.addMessage(
          user.id,
          targetConversationId,
          'assistant',
          content,
          [],
          [],
          meta
        );
      };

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
              turnKey,
            }
          );
          userMessageId = savedUserMessage.id ?? null;
          activePayloadRef.current = { ...nextPayload, userMessageId };
        }

        const storedMessages = await store.listMessages(user.id, conversationId, CONTEXT_LOAD_LIMIT);
        applyMessages(conversationId, storedMessages);

        const history = historySourceMessages(storedMessages, nextPayload, historyMode)
          // Locally generated rows are chat-visible but never agent-visible.
          .filter(
            (message) =>
              !message.buddy && message.kind !== 'welcome' && message.kind !== 'plugin_post'
          )
          .filter(
            (message) => message.content.trim().length > 0 || (message.attachments?.length ?? 0) > 0
          )
          .slice(-CONTEXT_MESSAGE_LIMIT)
          .map((message) => {
            if (message.role !== 'user') {
              return { role: 'assistant' as const, content: message.content };
            }

            const attachments = historyAttachments(message);
            return {
              role: 'user' as const,
              content: userContentWithAttachmentFallback(message.content, attachments),
              attachments,
            };
          });

        if (historyMode === 'append' && (text || nextPayload.attachments.length > 0)) {
          const attachments = toLlmAttachments(nextPayload.attachments);
          history.push({
            role: 'user',
            content: userContentWithAttachmentFallback(text, attachments),
            attachments,
          });
        }

        const current = history[history.length - 1];

        if (current?.role === 'user' && nextPayload.attachments.length > 0) {
          current.attachments = toLlmAttachments(nextPayload.attachments);
        }

        const settings = await loadAiSettings();
        onSettingsLoaded(isAiConfigured(settings), describeAiMode(settings));

        const context = getTurnContext(text);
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
          channelPurpose: context.channelPurpose,
mainChannelIndex: context.mainChannelIndex,
          channelPluginId: context.channelPluginId,
          onlyBoundPluginTools: context.onlyBoundPluginTools,
          mentionedPlugins: context.mentionedPlugins,
          pluginContextNotes: context.pluginContextNotes,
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

        // A deterministic "provider unavailable" fallback is not an answer.
        // Surface the real failure and keep the payload for Retry.
        if (result.providerFallback?.kind === 'unavailable') {
          dispatch({
            type: 'failed',
            failure: mapChatError({ kind: 'provider_unreachable' }, userMessageId),
          });
          publishTerminal('failed', 'provider');
          return;
        }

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
        const taskNotice: TaskNotice = {
          taskId: result.taskId,
          status: turnStatus,
          hybridState: result.hybridState,
          verified,
          reason: turnVerification.reason,
        };
        pendingSaveRef.current = {
          userId: user.id,
          conversationId,
          content: result.reply,
          traces: result.traces,
          artifacts: result.artifacts,
          meta: {
            toolEvents,
            agentId: scopeAgentId,
            agentTaskId: result.taskId,
            agentStatus: turnStatus,
            agentVerified: verified,
            verification: turnVerification,
            turnKey,
            ...(result.statusOverview ? { statusOverview: result.statusOverview } : {}),
            ...(expectsReplyFromReply(result.reply) ? { expectsReply: true } : {}),
          },
          taskNotice,
          replaceAssistantMessageId: nextPayload.replaceAssistantMessageId ?? null,
        };

        // Keep the turn active until its single durable write finishes. The
        // streaming row is removed while saving so a retry cannot append twice.
        abortRef.current = null;
        dispatch({ type: 'saving', taskNotice });

        try {
          await saveAssistant(pendingSaveRef.current);
          pendingSaveRef.current = null;
          if (completionHoldRef.current) {
            releaseTaskCompletions();
            completionHoldRef.current = false;
          }
          publishTerminal('done');
          for (const file of result.fileExports ?? []) {
            void shareArtifactFile(file).catch((shareError) => {
              console.warn('Could not share the exported calendar file.', shareError);
            });
          }
          dispatch({
            type: 'succeeded',
            taskNotice,
            clearPayload: verified,
          });
        } catch (saveError) {
          console.warn('[chat-turn] reply kept for save-only retry', saveError);
          keepCompletionHold = true;
          dispatch({
            type: 'failed',
            failure: mapChatError(saveError, userMessageId),
          });
          publishTerminal('failed', 'save');
          return;
        }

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
              const interrupted = await saveInterruptedReply(
                conversationId,
                partial,
                {
                  interrupted: true,
                  toolEvents: events,
                  agentId: scopeAgentId,
                  agentTaskId: taskId,
                  agentStatus: 'cancelled',
                  agentVerified: false,
                  turnKey,
                }
              );
              if (activePayloadRef.current) {
                activePayloadRef.current = {
                  ...activePayloadRef.current,
                  replaceAssistantMessageId: interrupted.id,
                };
              }
              await persistMessages(conversationId);
            } catch (persistError) {
              console.warn('Could not save the stopped reply.', persistError);
            }
          }
          publishTerminal('stopped');
        } else {
          const failure = mapChatError(error, userMessageId);
          console.warn('[chat-turn] failed', { kind: failure.kind, details: failure.details });
          dispatch({ type: 'failed', failure });

          if (conversationId !== null && partial) {
            try {
              const interrupted = await saveInterruptedReply(
                conversationId,
                partial,
                {
                  interrupted: true,
                  toolEvents: events,
                  agentId: scopeAgentId,
                  agentStatus: 'failed',
                  agentVerified: false,
                  turnKey,
                }
              );
              if (activePayloadRef.current) {
                activePayloadRef.current = {
                  ...activePayloadRef.current,
                  replaceAssistantMessageId: interrupted.id,
                };
              }
              await persistMessages(conversationId);
            } catch (persistError) {
              console.warn('Could not save the interrupted reply.', persistError);
            }
          }
          publishTerminal('failed', 'turn');
        }
      } finally {
        // A finished channel turn changes digest facts (awaiting reply,
        // unread, last activity). Best-effort and off the chat path.
        if (channelId && user) {
          void getChannelStore(db)
            .refreshChannelDigest(user.id, channelId)
            .catch(() => undefined);

          // Opt-in AI rewrite, only after a turn that produced text.
          if (streamRef.current.trim()) {
            void maybeBuildAiChannelDigest(db, user.id, channelId).catch(() => undefined);
          }
        }

        if (completionHoldRef.current && !keepCompletionHold) {
          releaseTaskCompletions({ drop: true });
          completionHoldRef.current = false;
        }
        abortRef.current = null;
        batcherRef.current?.dispose();
        batcherRef.current = null;
        streamRef.current = '';
        toolEventsRef.current.clear();
        runningRef.current = false;
      }
    },
    [
      activeIdRef,
      agent,
      applyMessages,
      channelId,
      db,
      dispatch,
      flushStream,
      getTurnContext,
      onConversationCreated,
      onSettingsLoaded,
      persistMessages,
      saveAssistant,
      scopeAgentId,
      state.status,
      store,
      user,
    ]
  );

  /** Retry only the failed write; the model reply is already in memory. */
  const retrySave = useCallback(async () => {
    const pending = pendingSaveRef.current;

    if (!pending || runningRef.current || isTurnActive(state.status)) {
      return;
    }

    runningRef.current = true;
    try {
      await saveAssistant(pending);
      pendingSaveRef.current = null;
      if (completionHoldRef.current) {
        releaseTaskCompletions();
        completionHoldRef.current = false;
      }
      dispatch({
        type: 'succeeded',
        taskNotice: pending.taskNotice,
        clearPayload: false,
      });
    } catch (error) {
      dispatch({ type: 'failed', failure: mapChatError(error, null) });
    } finally {
      runningRef.current = false;
    }
  }, [saveAssistant, state.status]);

  const retry = useCallback(async () => {
    if (pendingSaveRef.current) {
      await retrySave();
      return;
    }

    const payload = activePayloadRef.current;

    if (!payload || isTurnActive(state.status)) {
      return;
    }

    await run(payload, false);
  }, [retrySave, run, state.status]);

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
      if (runningRef.current || isTurnActive(state.status)) {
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
    if (completionHoldRef.current) {
      releaseTaskCompletions({ drop: true });
      completionHoldRef.current = false;
    }
    abortRef.current?.abort();
    abortRef.current = null;
    batcherRef.current?.dispose();
    batcherRef.current = null;
    streamRef.current = '';
    toolEventsRef.current.clear();
    activeTaskIdRef.current = null;
    activePayloadRef.current = null;
    pendingSaveRef.current = null;
    runningRef.current = false;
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
