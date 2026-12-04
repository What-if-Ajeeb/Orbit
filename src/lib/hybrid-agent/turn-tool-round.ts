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

  // Malformed JSON is a model mistake, not a runtime crash and not permission
  // to run the tool with empty arguments. Mark just that call as skipped.
  const parseErrors = new Map<number, string>();
  const parsedCalls: CapabilityPlanCall[] = [];
  const parsedIndexes: number[] = [];

  input.toolCalls.forEach((call, index) => {
    try {
      parsedCalls.push({ toolName: call.name, args: input.parseArguments(call.arguments) });
      parsedIndexes.push(index);
    } catch (error) {
      parseErrors.set(
        index,
        error instanceof Error ? error.message : 'Tool arguments are not valid JSON.'
      );
    }
  });

  const prepared = prepareToolRound(parsedCalls, validToolNames, schemas);
  const preparedByIndex = new Map<number, (typeof prepared)[number]>();
  parsedIndexes.forEach((callIndex, position) => {
    preparedByIndex.set(callIndex, prepared[position]);
  });

  const messages: LlmMessage[] = [];
  const executed: CapabilityPlanCall[] = [];
  let blocked = false;

  for (let index = 0; index < input.toolCalls.length; index += 1) {
    const modelCall = input.toolCalls[index];
    const preparedCall = preparedByIndex.get(index);
    const parseError = parseErrors.get(index);

    if (parseError) {
      messages.push({
        role: 'tool',
        toolCallId: modelCall.id,
        name: modelCall.name,
        content: JSON.stringify({
          ok: false,
          error: parseError,
          errorCode: 'TOOL_VALIDATION_FAILED',
        }),
      });
      continue;
    }

    if (!preparedCall) {
      messages.push({
        role: 'tool',
        toolCallId: modelCall.id,
        name: modelCall.name,
        content: JSON.stringify({
          ok: false,
          error: 'Tool call could not be prepared.',
          errorCode: 'TOOL_VALIDATION_FAILED',
        }),
      });
      continue;
    }

    if (preparedCall.skipped) {
      messages.push({
        role: 'tool',
        toolCallId: modelCall.id,
        name: modelCall.name,
        content: JSON.stringify({
          ok: false,
          error: preparedCall.skipped.error,
          errorCode: preparedCall.skipped.errorCode,
        }),
      });
      continue;
    }

    const call = await input.execute(preparedCall.call);
    executed.push(preparedCall.call);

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
