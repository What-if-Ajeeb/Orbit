import { MAX_HYBRID_AI_ROUNDS } from '@/engine/hybrid-agent/turn-constants';

export const DEFAULT_MAX_TURN_ROUNDS = MAX_HYBRID_AI_ROUNDS;

export type IterationPreparation = {
  round: number;
  maxRounds: number;
  isLastRound: boolean;
  /** Set when the caller must stop before calling the model. */
  abortReason: string | null;
};

/**
 * Prepare one model round. Pure and deterministic: no model call, no tools.
 * Mirrors Hermes' `turn_iteration_prep` boundary.
 */
export function prepareIteration(input: {
  round: number;
  signal?: AbortSignal;
  maxRounds?: number;
}): IterationPreparation {
  const maxRounds = input.maxRounds ?? DEFAULT_MAX_TURN_ROUNDS;

  if (!Number.isInteger(input.round) || input.round < 0) {
    throw new Error('Invalid iteration round.');
  }

  if (maxRounds < 1) {
    throw new Error('At least one model round is required.');
  }

  if (input.signal?.aborted) {
    return {
      round: input.round,
      maxRounds,
      isLastRound: false,
      abortReason: 'AI request cancelled.',
    };
  }

  return {
    round: input.round,
    maxRounds,
    isLastRound: input.round >= maxRounds - 1,
    abortReason: null,
  };
}
