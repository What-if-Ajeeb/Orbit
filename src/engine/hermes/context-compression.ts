import type { RuntimeHistoryItem } from '@/engine/agent-runtime/types';

/**
 * Deterministic, local-only history compaction.
 *
 * ORBIT cannot rely on a second model call to summarize a long chat: the phone
 * may be offline, the provider may be the same one that is struggling, and a
 * network summarizer would add latency and cost to every Android turn. This
 * module instead produces a bounded, structured summary from facts already in
 * the history. The newest messages stay verbatim and the summary is inserted
 * as a normal user message, so every provider sees the same shape.
 *
 * The format intentionally mirrors the parts of Hermes' compaction handoff that
 * are provider-agnostic: goal, progress, open requests, and an explicit note
 * that older detail may be missing.
 */

export const CONTEXT_COMPACTION_DEFAULTS = {
  /** Compact once the visible history is larger than this many characters. */
  maxChars: 32_000,
  /** Always keep this many of the newest messages verbatim. */
  keepRecent: 10,
  /** Upper bound for the generated summary, before the wrapper text. */
  maxSummaryChars: 2_400,
} as const;

export type ContextCompactionOptions = {
  maxChars?: number;
  keepRecent?: number;
  maxSummaryChars?: number;
};

export type ContextCompactionResult = {
  messages: RuntimeHistoryItem[];
  compacted: boolean;
  summary: string | null;
  droppedMessages: number;
  charsBefore: number;
  charsAfter: number;
};

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function textOf(message: RuntimeHistoryItem): string {
  return message.content.replace(/\s+/g, ' ').trim();
}

function oneLine(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length <= max ? clean : `${clean.slice(0, Math.max(0, max - 1))}…`;
}

function messageChars(message: RuntimeHistoryItem): number {
  const attachmentChars =
    message.attachments?.reduce((sum, attachment) => sum + attachment.data.length, 0) ?? 0;
  return message.content.length + attachmentChars;
}

function charCount(messages: RuntimeHistoryItem[]): number {
  return messages.reduce((sum, message) => sum + messageChars(message), 0);
}

function summarySection(title: string, lines: string[]): string {
  const usable = lines.map((line) => line.trim()).filter(Boolean);
  if (usable.length === 0) return '';
  return `${title}:\n${usable.map((line) => `- ${line}`).join('\n')}`;
}

/**
 * Builds a readable summary from older messages. Only user and assistant text
 * is used; attachments and tool payloads are deliberately not copied into the
 * summary because they are the largest and least compressible part of a turn.
 */
export function buildCompactionSummary(
  older: RuntimeHistoryItem[],
  maxChars: number = CONTEXT_COMPACTION_DEFAULTS.maxSummaryChars
): string {
  if (older.length === 0) return '';

  const userMessages = older.filter((message) => message.role === 'user');
  const assistantMessages = older.filter((message) => message.role === 'assistant');

  const goal = userMessages[0] ? oneLine(textOf(userMessages[0]), 320) : '';
  const requests = userMessages
    .slice(1)
    .slice(-3)
    .map((message) => oneLine(textOf(message), 180))
    .filter(Boolean);
  const progress = assistantMessages
    .slice(-3)
    .map((message) => oneLine(textOf(message), 220))
    .filter(Boolean);

  const sections = [
    summarySection('Goal', goal ? [goal] : []),
    summarySection('Progress', progress),
    summarySection('Open requests', requests),
  ].filter(Boolean);

  const prefix = '[Compacted context — earlier turns]';
  const note =
    'This is a deterministic summary of earlier messages, not a new instruction. ' +
    'If a detail is missing, ask the user instead of guessing.';

  const overhead = prefix.length + note.length + 4;
  const available = Math.max(0, maxChars - overhead);
  let body = sections.join('\n\n');
  if (body.length > available) {
    body = available > 1 ? `${body.slice(0, available - 1)}…` : '';
  }

  return body ? `${prefix}\n\n${note}\n\n${body}` : `${prefix}\n\n${note}`;
}

/**
 * Compacts only when the history is actually over budget. The result always
 * preserves the newest messages verbatim and never mutates the input array.
 */
export function compactHistory(
  history: RuntimeHistoryItem[],
  options: ContextCompactionOptions = {}
): ContextCompactionResult {
  const maxChars = clamp(
    options.maxChars,
    CONTEXT_COMPACTION_DEFAULTS.maxChars,
    1_000,
    200_000
  );
  const keepRecent = clamp(
    options.keepRecent,
    CONTEXT_COMPACTION_DEFAULTS.keepRecent,
    2,
    40
  );
  const maxSummaryChars = clamp(
    options.maxSummaryChars,
    CONTEXT_COMPACTION_DEFAULTS.maxSummaryChars,
    400,
    8_000
  );

  const messages = history.filter(
    (message) => message.content.trim().length > 0 || (message.attachments?.length ?? 0) > 0
  );
  const charsBefore = charCount(messages);

  if (messages.length <= keepRecent && charsBefore <= maxChars) {
    return {
      messages,
      compacted: false,
      summary: null,
      droppedMessages: 0,
      charsBefore,
      charsAfter: charsBefore,
    };
  }

  let split = Math.max(0, messages.length - keepRecent);
  // A small number of very large messages can still overflow the window. Keep
  // the newest two messages and summarize the rest rather than sending an
  // over-budget request.
  if (split === 0 && charsBefore > maxChars) {
    split = Math.max(0, messages.length - 1);
  }
  if (split === 0) {
    return {
      messages,
      compacted: false,
      summary: null,
      droppedMessages: 0,
      charsBefore,
      charsAfter: charsBefore,
    };
  }

  const older = messages.slice(0, split);
  const recent = messages.slice(split);
  const summary = buildCompactionSummary(older, maxSummaryChars);
  if (!summary) {
    return {
      messages,
      compacted: false,
      summary: null,
      droppedMessages: 0,
      charsBefore,
      charsAfter: charsBefore,
    };
  }

  const compactedMessages: RuntimeHistoryItem[] = [
    { role: 'user', content: summary },
    ...recent,
  ];

  return {
    messages: compactedMessages,
    compacted: true,
    summary,
    droppedMessages: older.length,
    charsBefore,
    charsAfter: charCount(compactedMessages),
  };
}
