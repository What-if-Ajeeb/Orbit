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
import { planSpeech, takeSentences } from '@/features/voice/model/speechText';
import {
  initialVoiceSession,
  voiceSessionReducer,
  type VoiceSession,
  type VoiceSessionEvent,
} from '@/features/voice/model/voiceSessionReducer';
import { getChatStore } from '@/engine/chat/chat';
import {
  WORKSPACE_PROJECT_ID,
  WORKSPACE_PROJECT_LABEL,
} from '@/engine/chat/project-scopes';
import { permissionManager } from '@/engine/permissions/index';
import { MASTER_AGENT } from '@/engine/permissions/agents';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import { useSession } from '@/platform/auth/context';
import {
  VoiceSessionDriver,
  type VoiceSpeakHandlers,
} from '@/platform/voice/voice-session-driver';
import { VoiceSttSession } from '@/platform/voice/voice-stt-session';
import { VoiceTtsQueue } from '@/platform/voice/voice-tts';

type UseVoiceModeOptions = {
  conversationId: number | null;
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
}

export function useVoiceMode({ conversationId }: UseVoiceModeOptions) {
  const db = useSQLiteContext();
  const { user } = useSession();
  const userId = user?.id ?? null;
  const store = useMemo(() => getChatStore(db), [db]);
  const agent = MASTER_AGENT;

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
  const [interim, setInterim] = useState('');
  const [level, setLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [spokenReplies, setSpokenRepliesState] = useState(true);
  const [attachments, setAttachments] = useState<PickedAttachment[]>([]);

  const spokenRepliesRef = useRef(true);
  const attachmentsRef = useRef<PickedAttachment[]>([]);
  const sendRef = useRef<(text: string) => void>(() => undefined);
  const driverRef = useRef<VoiceSessionDriver<VoiceSession, VoiceSessionEvent> | null>(null);

  const stt = useMemo(() => new VoiceSttSession(), []);
  const tts = useMemo(() => new TtsBridge(), []);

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
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    if (conversationId !== null) {
      void openConversation(conversationId);
    }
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
      channelPurpose: null,
      mainChannelIndex: null,
      channelPluginId: null,
      onlyBoundPluginTools: false,
      mentionedPlugins: [],
    }),
    []
  );

  const turn = useChatTurn({
    db,
    user,
    agent,
    scopeAgentId: agent.id,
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
            onFinal: (text) => {
              setInterim('');
              options.onFinal(text);
              sendRef.current(text);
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
        error: (message, at) => ({ type: 'error', message, at }),
      },
      language: 'en-US',
      preferOnDevice: true,
      onSession: setSession,
      onInterim: setInterim,
      onLevel: setLevel,
      onError: setVoiceError,
    });

    driverRef.current = driver;

    return () => {
      driverRef.current = null;
      stt.cancel();
      tts.stop();
    };
  }, [stt, tts]);

  const streamed = useRef({ length: 0, buffer: '' });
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

    if (text.length < streamed.current.length) {
      streamed.current = { length: 0, buffer: '' };
    }

    streamed.current.buffer += text.slice(streamed.current.length);
    streamed.current.length = text.length;

    const { sentences, rest } = takeSentences(streamed.current.buffer);
    streamed.current.buffer = rest;

    if (!spokenRepliesRef.current) {
      return;
    }

    for (const sentence of sentences) {
      for (const spoken of planSpeech(sentence).sentences) {
        driverRef.current?.dispatch({ type: 'agentSentence', text: spoken, at: Date.now() });
      }
    }
  }, [turn.state.streamedText]);

  useEffect(() => {
    const status = turn.state.status;

    if (status === 'done' || status === 'stopped') {
      const tail = streamed.current.buffer.trim();
      streamed.current.buffer = '';

      if (tail && spokenRepliesRef.current) {
        for (const spoken of planSpeech(tail).sentences) {
          driverRef.current?.dispatch({ type: 'agentSentence', text: spoken, at: Date.now() });
        }
      }

      driverRef.current?.dispatch({ type: 'agentDone', at: Date.now() });
      return;
    }

    if (status === 'failed') {
      driverRef.current?.dispatch({
        type: 'error',
        message: turn.state.failure?.message ?? 'The turn could not be completed.',
        at: Date.now(),
      });
    }
  }, [turn.state.failure?.message, turn.state.status]);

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
    const subscription = AppState.addEventListener('change', (state) => {
      driverRef.current?.dispatch(
        state === 'active'
          ? { type: 'foregrounded', at: Date.now() }
          : { type: 'backgrounded', at: Date.now() }
      );
    });

    return () => subscription.remove();
  }, []);

  function tapMic() {
    setVoiceError(null);
    driverRef.current?.dispatch({ type: 'tapMic', at: Date.now() });
  }

  function close() {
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
    interim,
    isSending: turn.isActive,
    level,
    messages,
    pendingApproval: pendingApprovalId !== null,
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
