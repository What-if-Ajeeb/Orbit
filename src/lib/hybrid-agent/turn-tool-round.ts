import type { LlmMessage, LlmToolCall, LlmToolDefinition } from '../ai/types';
import type { CapabilityPlanCall } from '../agent-runtime/types';
import { prepareToolRound } from './turn-tool-validation';

export type TurnToolRoundResult = {
  /** One paired tool message per emitted call, including skipped calls. */
  messages: LlmMessage[];
  /** Calls that actually reached the executor. */
  executed: CapabilityPlanCall[];
  blocked: boolean;
};

/**
 * Execute one model tool round. Validation/dedupe/cap happen before any side
 * effect; each emitted call still receives a paired result. Persistence and
 * policy stay inside the caller's executor.
 */
export async function runTurnToolRound(input: {
  toolCalls: LlmToolCall[];
  toolDefinitions: LlmToolDefinition[];
  parseArguments: (raw: string) => Record<string, unknown>;
  execute: (call: CapabilityPlanCall) => Promise<{ content: string }>;
  isBlocked: () => boolean;
}): Promise<TurnToolRoundResult> {
  const validToolNames = new Set(input.toolDefinitions.map((definition) => definition.name));
  const schemas = new Map(
    input.toolDefinitions.map((definition) => [definition.name, definition.parameters])
  );
  const preparedCalls = prepareToolRound(
    input.toolCalls.map((call) => ({
      toolName: call.name,
      args: input.parseArguments(call.arguments),
    })),
    validToolNames,
    schemas
  );

  const messages: LlmMessage[] = [];
  const executed: CapabilityPlanCall[] = [];
  let blocked = false;

  for (let index = 0; index < preparedCalls.length; index += 1) {
    const modelCall = input.toolCalls[index];
    const prepared = preparedCalls[index];

    if (prepared.skipped) {
      messages.push({
        role: 'tool',
        toolCallId: modelCall.id,
        name: modelCall.name,
        content: JSON.stringify({
          ok: false,
          error: prepared.skipped.error,
          errorCode: prepared.skipped.errorCode,
        }),
      });
      continue;
    }

    const call = await input.execute(prepared.call);
    executed.push(prepared.call);

    // Pair the result before checking blocked so the transcript never contains
    // an assistant tool call without a matching tool result.
    messages.push({
      role: 'tool',
      toolCallId: modelCall.id,
      name: modelCall.name,
      content: call.content,
    });

    if (input.isBlocked()) {
      blocked = true;
      break;
    }
  }

  return { messages, executed, blocked };
}
