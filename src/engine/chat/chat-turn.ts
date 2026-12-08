import type { AgentTaskStatus } from '@/engine/agent-runtime/types';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import type { ToolExecutionEvent } from '@/engine/chat/chat';
import type { HybridTaskState } from '@/engine/hybrid-agent/types';

export type ChatTurnStatus =
  | 'idle'
  | 'sending'
  | 'streaming'
  | 'saving'
  | 'done'
  | 'failed'
  | 'stopped';

export type ChatTurnFailureKind =
  | 'offline'
  | 'provider_unreachable'
  | 'invalid_key'
  | 'model_not_found'
  | 'rate_limited'
  | 'timeout'
  | 'storage'
  | 'unknown';

export type ChatTurnHistoryMode = 'existing' | 'append' | 'regenerate';

export type ChatTurnPayload = {
  text: string;
  attachments: PickedAttachment[];
  /** Set once the turn's user row exists so the failure can render under it. */
  userMessageId?: number | null;
  /** Regeneration reuses the stored user turn and drops the reply being replaced. */
  historyMode?: ChatTurnHistoryMode;
  /** Assistant row replaced by a regenerate or an interrupted-reply retry. */
  replaceAssistantMessageId?: number | null;
};

export type ChatTurnFailure = {
  kind: ChatTurnFailureKind;
  message: string;
  /** Sanitized provider text, shown only inside the Details expander. */
  details?: string;
  userMessageId: number | null;
};

export type TaskNotice = {
  taskId: string;
  status: AgentTaskStatus;
  hybridState?: HybridTaskState;
  verified: boolean;
  reason: string;
};

export type ChatTurnState = {
  status: ChatTurnStatus;
  streamedText: string;
  toolEvents: ToolExecutionEvent[];
  failure: ChatTurnFailure | null;
  taskNotice: TaskNotice | null;
  payload: ChatTurnPayload | null;
};

export type ChatTurnAction =
  | { type: 'start'; payload: ChatTurnPayload }
  | { type: 'stream'; text: string }
  | { type: 'tool'; events: ToolExecutionEvent[] }
  | { type: 'saving'; taskNotice: TaskNotice }
  | { type: 'succeeded'; taskNotice: TaskNotice; clearPayload: boolean }
  | { type: 'failed'; failure: ChatTurnFailure }
  | { type: 'stopRequested' }
  | { type: 'stopped'; taskNotice: TaskNotice }
  | { type: 'reset' }
  | { type: 'clearFailure' };

export const initialChatTurnState: ChatTurnState = {
  status: 'idle',
  streamedText: '',
  toolEvents: [],
  failure: null,
  taskNotice: null,
  payload: null,
};

export function isTurnActive(status: ChatTurnStatus): boolean {
  return status === 'sending' || status === 'streaming' || status === 'saving';
}

export function turnReducer(state: ChatTurnState, action: ChatTurnAction): ChatTurnState {
  switch (action.type) {
    case 'start':
      return {
        status: 'sending',
        streamedText: '',
        toolEvents: [],
        failure: null,
        taskNotice: null,
        payload: action.payload,
      };
    case 'stream':
      return {
        ...state,
        status: 'streaming',
        streamedText: action.text,
      };
    case 'tool':
      return {
        ...state,
        toolEvents: action.events,
      };
    case 'saving':
      return {
        ...state,
        status: 'saving',
        streamedText: '',
        taskNotice: action.taskNotice,
      };
    case 'succeeded':
      return {
        ...state,
        status: 'done',
        taskNotice: action.taskNotice,
        failure: null,
        payload: action.clearPayload ? null : state.payload,
      };
    case 'failed':
      return {
        ...state,
        status: 'failed',
        failure: action.failure,
        taskNotice: null,
      };
    case 'stopRequested':
      return {
        ...state,
        status: 'stopped',
        failure: null,
      };
    case 'stopped':
      return {
        ...state,
        status: 'stopped',
        taskNotice: action.taskNotice,
        failure: null,
      };
    case 'reset':
      return initialChatTurnState;
    case 'clearFailure':
      return state.status === 'failed'
        ? { ...state, status: 'idle', failure: null }
        : { ...state, failure: null };
    default:
      return state;
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return typeof error === 'string' ? error : '';
}

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object' || !('status' in error)) {
    return null;
  }

  const value = (error as { status?: unknown }).status;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function errorKind(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('kind' in error)) {
    return null;
  }

  const value = (error as { kind?: unknown }).kind;
  return typeof value === 'string' ? value.toLowerCase() : null;
}

function sanitizeDetails(error: unknown): string | undefined {
  const text = errorText(error).replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 500) : undefined;
}

function looksLikeStorageError(error: unknown): boolean {
  const message = errorText(error).toLowerCase();
  return (
    errorKind(error) === 'storage' ||
    message.includes('sqlite') ||
    message.includes('transaction') ||
    message.includes('database') ||
    message.includes('cannot start') ||
    message.includes('begin') ||
    message.includes('commit') ||
    message.includes('rollback') ||
    message.includes('locked')
  );
}

function looksOffline(error: unknown): boolean {
  const message = errorText(error).toLowerCase();
  return (
    errorKind(error) === 'network' ||
    message.includes('network') ||
    message.includes('offline') ||
    message.includes('failed to fetch') ||
    message.includes('could not reach')
  );
}

const FRIENDLY_MESSAGES: Record<ChatTurnFailureKind, string> = {
  offline: "You're offline or the connection dropped. Check your connection and try again.",
  provider_unreachable:
    'AI could not be reached. Start Ollama on this phone, or open Settings → AI Connection and add a cloud API key (DeepSeek, OpenAI, etc.).',
  invalid_key:
    'AI needs a valid API key. Open Settings → AI Connection, choose a cloud provider, paste the key, Save, then Test connection.',
  model_not_found:
    "The selected model isn't available. Open Settings → AI Connection, pick an installed model (or pull one in Ollama), then try again.",
  rate_limited: "You've hit the provider's rate limit. Wait a moment and try again.",
  timeout: 'The reply took too long. Try a shorter message, or check Ollama/cloud status in Settings → AI Connection.',
  storage: "Couldn't save this message. Try again.",
  unknown: 'Something went wrong while getting this reply. Check Settings → AI Connection, then try again.',
};

/** Maps errors to calm, actionable text. Raw SQLite/stack text never reaches the UI. */
export function mapChatError(error: unknown, userMessageId: number | null = null): ChatTurnFailure {
  const message = errorText(error).toLowerCase();
  const status = errorStatus(error);
  const kind = errorKind(error);

  let failureKind: ChatTurnFailureKind = 'unknown';

  if (looksLikeStorageError(error)) {
    failureKind = 'storage';
  } else if (
    status === 401 ||
    status === 403 ||
    kind === 'not_configured' ||
    message.includes('api key is invalid') ||
    message.includes('api key is missing') ||
    message.includes('not configured') ||
    message.includes('no ai adapter')
  ) {
    failureKind = 'invalid_key';
  } else if (
    status === 404 ||
    message.includes('model or endpoint not found') ||
    message.includes('model is not available')
  ) {
    failureKind = 'model_not_found';
  } else if (
    status === 429 ||
    kind === 'rate_limited' ||
    message.includes('rate limit') ||
    message.includes('too many requests')
  ) {
    failureKind = 'rate_limited';
  } else if (
    (error as { code?: unknown } | null)?.code === 'timeout' ||
    status === 408 ||
    message.includes('timed out') ||
    message.includes('did not respond')
  ) {
    failureKind = 'timeout';
  } else if (looksOffline(error)) {
    failureKind = 'offline';
  } else if (
    (status !== null && status >= 500) ||
    kind === 'provider_unreachable' ||
    message.includes('provider is having trouble') ||
    message.includes('unreachable') ||
    message.includes('could not reach') ||
    kind === 'network'
  ) {
    failureKind = 'provider_unreachable';
  }

  const explicit = errorText(error).trim();
  const messageForUser =
    explicit &&
    explicit.length >= 24 &&
    explicit.length <= 280 &&
    (failureKind === 'provider_unreachable' ||
      failureKind === 'invalid_key' ||
      failureKind === 'model_not_found')
      ? explicit
      : FRIENDLY_MESSAGES[failureKind];

  return {
    kind: failureKind,
    message: messageForUser,
    ...(failureKind === 'storage' ? {} : { details: sanitizeDetails(error) }),
    userMessageId,
  };
}

/** True when a task notice represents something the user still needs to handle. */
export function isTaskNoticeActionable(notice: TaskNotice | null): boolean {
  if (!notice || notice.verified) {
    return false;
  }

  return (
    notice.status === 'awaiting_approval' ||
    notice.status === 'blocked' ||
    notice.status === 'paused' ||
    notice.status === 'needs_review' ||
    notice.status === 'failed' ||
    notice.hybridState === 'BLOCKED'
  );
}

export type StreamBatcher = {
  append: (delta: string) => void;
  flush: () => void;
  dispose: () => void;
  readonly text: string;
};

/** Coalesces high-frequency text deltas into one UI update per short window. */
export function createStreamBatcher(emit: (text: string) => void, delayMs = 50): StreamBatcher {
  let value = '';
  let emitted = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  return {
    append(delta: string) {
      value += delta;
      emitted = false;

      if (timer) {
        return;
      }

      timer = setTimeout(() => {
        timer = null;
        emitted = true;
        emit(value);
      }, delayMs);
    },
    flush() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }

      if (value && !emitted) {
        emitted = true;
        emit(value);
      }
    },
    dispose() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    get text() {
      return value;
    },
  };
}

export function isChatTurnCancelledError(error: unknown): boolean {
  if (
    error &&
    typeof error === 'object' &&
    ((error as { name?: unknown }).name === 'AgentTurnCancelledError' ||
      (error as { code?: unknown }).code === 'cancelled')
  ) {
    return true;
  }

  return (
    error instanceof Error &&
    (error.name === 'AbortError' ||
      error.message === 'AI request cancelled.' ||
      /^(?:tool|operation|request) cancelled/i.test(error.message))
  );
}

export function cancelledTaskId(error: unknown): string | null {
  if (!error || typeof error !== 'object' || !('taskId' in error)) {
    return null;
  }

  const value = (error as { taskId?: unknown }).taskId;
  return typeof value === 'string' ? value : null;
}
