import type { AiSettings } from '@/engine/ai/settings';
import type { LlmMessage, LlmToolDefinition } from '@/engine/ai/types';
import { requestCompletionWithSystemFallback } from '@/engine/hermes/provider-fallback';

export type TurnCompletion = Awaited<ReturnType<typeof requestCompletionWithSystemFallback>>;

/**
 * One model call for an agent round. No tool execution and no persistence:
 * the controller owns those boundaries.
 */
export async function callTurnModel(input: {
  settings: AiSettings;
  messages: LlmMessage[];
  tools: LlmToolDefinition[];
  snapshotId: string;
  signal?: AbortSignal;
  onTextDelta?: (delta: string) => void;
}): Promise<TurnCompletion> {
  if (input.signal?.aborted) {
    throw new Error('AI request cancelled.');
  }

  return requestCompletionWithSystemFallback({
    settings: input.settings,
    messages: input.messages,
    tools: input.tools,
    options: {
      ...(input.onTextDelta ? { onTextDelta: input.onTextDelta } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
    },
    snapshotId: input.snapshotId,
  });
}
