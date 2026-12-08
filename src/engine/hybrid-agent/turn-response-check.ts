import type { LlmToolCall, LlmTurn } from '@/engine/ai/types';

export type TurnResponseDecision =
  | {
      action: 'final';
      reason: 'text' | 'empty' | 'wrap_up';
      text: string;
    }
  | {
      action: 'tools';
      text: string;
      toolCalls: LlmToolCall[];
    };

/**
 * Decide whether the model's response ends the turn or needs a tool round.
 * A wrap-up grace call is always final even if the model still emits tools.
 */
export function checkTurnResponse(
  turn: LlmTurn,
  options: { wrapUp: boolean }
): TurnResponseDecision {
  const text = turn.text ?? '';

  if (options.wrapUp) {
    return { action: 'final', reason: 'wrap_up', text };
  }

  if (turn.toolCalls.length > 0) {
    return { action: 'tools', text, toolCalls: turn.toolCalls };
  }

  return {
    action: 'final',
    reason: text.trim().length > 0 ? 'text' : 'empty',
    text,
  };
}
