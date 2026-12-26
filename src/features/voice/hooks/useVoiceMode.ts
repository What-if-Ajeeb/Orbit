import { useSQLiteContext } from 'expo-sqlite';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { AppState } from 'react-native';

import { useChatTurn, useConversationState } from '@/features/chat';
import { DEFAULT_VOICE_LANGUAGE, type VoiceLanguage } from '@/features/voice/model/languages';
import { VoiceTurnGate } from '@/features/voice/model/voiceTurnGate';
import { StreamingSpeechSplitter } from '@/features/voice/model/speechText';
import {
  initialVoiceSession,
  voiceAppStateEvent,
  voiceSessionReducer,
  type VoiceSession,
  type VoiceSessionEvent,
} from '@/features/voice/model/voiceSessionReducer';
import { getChatStore } from '@/engine/chat/chat';
import {
  WORKSPACE_PROJECT_ID,
  WORKSPACE_PROJECT_LABEL,
} from '@/engine/chat/project-scopes';
import { permissionManager, type AgentIdentity } from '@/engine/permissions/index';
import { MASTER_AGENT } from '@/engine/permissions/agents';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import { useSession } from '@/platform/auth/context';
import {
  VoiceSessionDriver,
  type VoiceSpeakHandlers,
} from '@/platform/voice/voice-session-driver';
import { VoiceSttSession } from '@/platform/voice/voice-stt-session';
import { VoiceTtsQueue } from '@/platform/voice/voice-tts';
import { voiceError as logVoiceError, voiceLog } from '@/platform/voice/voice-log';

export const NO_REPLY_TIMEOUT_MS = 30_000;

export type VoiceEventLogEntry = {
  type: string;
  at: number;
  code?: string;
};

type UseVoiceModeOptions = {
  conversationId: number | null;
  agent?: AgentIdentity;
  channelId?: string | null;
  channelPurpose?: string | null;
  channelPluginId?: string | null;
  onlyBoundPluginTools?: boolean;
  language?: VoiceLanguage;
  preferOnDevice?: boolean;
};

/** Keeps per-sentence TTS callbacks out of React render state. */
class TtsBridge {
  private handlers: VoiceSpeakHandlers[] = [];
  private readonly queue: VoiceTtsQueue;

  constructor() {
    this.queue = new VoiceTtsQueue({
      onSentenceDone: () => this.handlers.shift()?.onDone(),
      onError: (error) => this.handlers.shift()?.onError(error),
    });
  }

  speak(sentence: string, handlers: VoiceSpeakHandlers): void {
    this.handlers.push(handlers);
    this.queue.enqueue(sentence);
  }

  stop(): void {
    this.queue.stop();
    this.handlers = [];
  }

  prepare(): Promise<void> {
    return this.queue.prepare();
  }

  setLanguage(language: string): void {
    this.queue.setSettings({ language });
  }
}

export function useVoiceMode({
  conversationId,
  agent = MASTER_AGENT,
  channelId = null,
  channelPurpose = null,
  channelPluginId = null,
  onlyBoundPluginTools = false,
  language = DEFAULT_VOICE_LANGUAGE,
  preferOnDevice = false,
}: UseVoiceModeOptions) {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const store = useMemo(() => getChatStore(db), [db]);
  const conversation = useConversationState({
    store,
    userId,
    scopeKey: agent.id,
  });
  const {
    activeId,
    messages,
    activeIdRef,
    setMessages,
    adoptConversation,
    refreshList,
    openConversation,
  } = conversation;

  const [session, setSession] = useState<VoiceSession>(() =>
    initialVoiceSession({ now: Date.now() })
  );
  const [loadedConversationId, setLoadedConversationId] = useState<number | null>(null);
  const ready = conversationId === null || loadedConversationId === conversationId;
  const [interim, setInterim] = useState('');
  const [level, setLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [spokenReplies, setSpokenRepliesState] = useState(true);
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);
  const [eventLog, setEventLog] = useState<VoiceEventLogEntry[]>([]);
  const [turnGate] = useState(() => new VoiceTurnGate());
  const turnActiveRef = useRef(false);
  const stopTurnRef = useRef<(() => void) | null>(null);

  const spokenRepliesRef = useRef(true);
  const attachmentsRef = useRef<PickedAttachment[]>([]);
  const sendRef = useRef<(text: string) => void>(() => undefined);
  const driverRef = useRef<VoiceSessionDriver<VoiceSession, VoiceSessionEvent> | null>(null);

  const stt = useMemo(() => new VoiceSttSession(), []);
  const tts = useMemo(() => new TtsBridge(), []);
  const speech = useMemo(() => new StreamingSpeechSplitter(), []);

  useEffect(
    () => () => {
      stt.cancel();
      tts.stop();
    },
    [stt, tts]
  );

  useEffect(() => {
    spokenRepliesRef.current = spokenReplies;
  }, [spokenReplies]);

  useEffect(() => {
    tts.setLanguage(language);
    void tts.prepare().catch((error: unknown) => {
      setVoiceError(error instanceof Error ? error.message : 'Speech output is unavailable.');
    });
  }, [language, tts]);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    if (conversationId === null) {
      return;
    }

    let active = true;
    void openConversation(conversationId).then(() => {
      if (active) setLoadedConversationId(conversationId);
    });

    return () => {
      active = false;
    };
  }, [conversationId, openConversation]);

  const refreshConversations = useCallback(async () => {
    await refreshList();
  }, [refreshList]);

  const onSettingsLoaded = useCallback(() => undefined, []);

  const getTurnContext = useCallback(
    (_text: string) => ({
      projectId: WORKSPACE_PROJECT_ID,
      projectLabel: WORKSPACE_PROJECT_LABEL,
      creatorMode: false,
      channelPurpose,
      mainChannelIndex: null,
      channelPluginId,
      onlyBoundPluginTools,
      mentionedPlugins: [],
      pluginContextNotes: [],
    }),
    [channelPluginId, channelPurpose, onlyBoundPluginTools]
  );

  const turn = useChatTurn({
    db,
    user,
    agent,
    scopeAgentId: agent.id,
    channelId,
    store,
    activeIdRef,
    onConversationCreated: adoptConversation,
    onMessagesChanged: setMessages,
    onConversationsRefreshed: refreshConversations,
    onSettingsLoaded,
    getTurnContext,
  });

  const { run } = turn;

  function send(text: string) {
    const clean = text.trim();
    voiceLog('AI request started', { chars: clean.length, conversationId: activeIdRef.current });

    if (!clean) {
      return;
    }

    const payload = {
      text: clean,
      attachments: [...attachmentsRef.current],
      historyMode: 'append' as const,
    };
    setAttachments([]);
    void run(payload, true);
  }

  useEffect(() => {
    sendRef.current = send;
  });

  useEffect(() => {
    const driver = new VoiceSessionDriver<VoiceSession, VoiceSessionEvent>({
      adapters: {
        listen: (options) => {
          void stt.start({
            language: options.language,
            preferOnDevice: options.preferOnDevice,
            onInterim: options.onInterim,
            onLevel: options.onLevel,
            onError: options.onError,
            onEnd: options.onEnd,
            onFinal: (text) => {
              setInterim('');
              const action = turnGate.request(text, turnActiveRef.current);

              if (action === 'queued') {
                stopTurnRef.current?.();
              }

              options.onFinal(text);

              if (action === 'send') {
                sendRef.current(text);
              }
            },
          });
        },
        stopListening: () => stt.stop(),
        cancelListening: () => stt.cancel(),
        speak: (sentence, handlers) => tts.speak(sentence, handlers),
        stopSpeaking: () => tts.stop(),
      },
      initialSession: initialVoiceSession(),
      reducer: voiceSessionReducer,
      makeEvent: {
        speechFinal: (text, at) => ({ type: 'speechFinal', text, at }),
        ttsDone: (at) => ({ type: 'ttsDone', at }),
        error: (message, at, code) => ({ type: 'error', message, at, code }),
      },
      language: 'en-US',
      preferOnDevice: true,
      onSession: setSession,
      onEvent: (event) =>
        setEventLog((current) => [
          ...current.slice(-39),
          {
            type: event.type,
            at: Date.now(),
            code: 'code' in event && typeof event.code === 'string' ? event.code : undefined,
          },
        ]),
      onInterim: setInterim,
      onLevel: setLevel,
      onError: setVoiceError,
    });

    driverRef.current = driver;
    voiceLog('Session driver created');

    return () => {
      driverRef.current = null;
      turnGate.clear();
      stt.cancel();
      tts.stop();
    };
  }, [stt, tts, turnGate]);

  const streamedLength = useRef(0);
  const previousTurnStatus = useRef(turn.state.status);

  useEffect(() => {
    const status = turn.state.status;
    const previous = previousTurnStatus.current;
    previousTurnStatus.current = status;

    if (
      (status === 'sending' || status === 'streaming') &&
      previous !== 'sending' &&
      previous !== 'streaming'
    ) {
      driverRef.current?.dispatch({ type: 'agentStarted', at: Date.now() });
    }
  }, [turn.state.status]);

  useEffect(() => {
    const text = turn.state.streamedText;

    if (text.length < streamedLength.current) {
      streamedLength.current = 0;
      speech.reset();
    }

    const delta = text.slice(streamedLength.current);
    streamedLength.current = text.length;
    const sentences = speech.push(delta);

    if (!spokenRepliesRef.current) {
      return;
    }

    for (const sentence of sentences) {
      driverRef.current?.dispatch({ type: 'agentSentence', text: sentence, at: Date.now() });
    }
  }, [speech, turn.state.streamedText]);

  useEffect(() => {
    const status = turn.state.status;

    if (status === 'done' || status === 'stopped') {
      if (turnGate.hasPending()) {
        return;
      }

      voiceLog('AI response received', {
        status,
        chars: turn.state.streamedText.length,
      });
      const sentences = speech.flush();

      if (spokenRepliesRef.current) {
        for (const sentence of sentences) {
          driverRef.current?.dispatch({ type: 'agentSentence', text: sentence, at: Date.now() });
        }
      }

      driverRef.current?.dispatch({ type: 'agentDone', at: Date.now() });
      return;
    }

    if (status === 'failed') {
      if (turnGate.hasPending()) {
        return;
      }

      logVoiceError('AI turn failed', turn.state.failure);
      speech.reset();
      driverRef.current?.dispatch({
        type: 'error',
        message: turn.state.failure?.message ?? 'The turn could not be completed.',
        at: Date.now(),
      });
    }
  }, [
    speech,
    turn.state.failure,
    turn.state.status,
    turn.state.streamedText.length,
    turnGate,
  ]);
  useEffect(() => {
    turnActiveRef.current = turn.isActive;
    stopTurnRef.current = turn.stop;

    if (!turn.isActive) {
      const pending = turnGate.takeOnSettle(false);

      if (pending) {
        sendRef.current(pending);
      }
    }
  }, [turn.isActive, turn.stop, turnGate]);


  const permissionState = useSyncExternalStore(
    (listener) => permissionManager.subscribe(listener),
    () => permissionManager.getState(),
    () => permissionManager.getState()
  );
  const pendingApproval = userId
    ? permissionState.queue.find((entry) => entry.userId === userId)
    : undefined;
  const pendingApprovalId = pendingApproval?.id ?? null;

  useEffect(() => {
    if (pendingApprovalId) {
      driverRef.current?.dispatch({ type: 'approvalNeeded', at: Date.now() });
    }
  }, [pendingApprovalId]);

  useEffect(() => {
    if (session.status !== 'thinking' || turn.state.streamedText.length > 0) {
      return;
    }

    const timer = setTimeout(() => {
      if (driverRef.current?.getSession().status === 'thinking') {
        driverRef.current.dispatch({
          type: 'error',
          message: 'Orbit did not reply. Check the model connection.',
          code: 'no-reply',
          at: Date.now(),
        });
      }
    }, NO_REPLY_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [session.status, turn.state.streamedText]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const event = voiceAppStateEvent(state, Date.now());
      if (event) driverRef.current?.dispatch(event);
    });

    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (session.status !== 'paused' && session.status !== 'error') {
      return;
    }

    let active = true;
    void stt.reconcilePaused().then((nativeState) => {
      if (!active || !nativeState) {
        return;
      }

      setEventLog((current) => [
        ...current.slice(-39),
        { type: 'native-active-while-paused', at: Date.now(), code: nativeState },
      ]);
    });

    return () => {
      active = false;
    };
  }, [session.status, stt]);

  function tapMic() {
    setVoiceError(null);
    driverRef.current?.dispatch({ type: 'tapMic', at: Date.now() });
  }

  function close() {
    turnGate.clear();
    driverRef.current?.dispatch({ type: 'close', at: Date.now() });
  }

  function setSpokenReplies(next: boolean) {
    setSpokenRepliesState(next);

    if (!next) {
      tts.stop();
      if (driverRef.current?.getSession().status === 'speaking') {
        driverRef.current.dispatch({ type: 'bargeIn', at: Date.now() });
      }
    }
  }

  const latestToolName =
    turn.state.toolEvents[turn.state.toolEvents.length - 1]?.toolName ?? null;

  return {
    activeId,
    attachments,
    close,
    eventLog,
    interim,
    isSending: turn.isActive,
    level,
    messages,
    pendingApproval: pendingApprovalId !== null,
    ready,
    session,
    setAttachments,
    setSpokenReplies,
    spokenReplies,
    streamedText: turn.state.streamedText,
    tapMic,
    voiceError,
    latestToolName,
  };
}
