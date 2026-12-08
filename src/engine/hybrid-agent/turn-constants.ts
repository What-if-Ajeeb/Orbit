/** Maximum model rounds for one hybrid turn. */
export const MAX_HYBRID_AI_ROUNDS = 6;

/**
 * Consecutive rounds in which every emitted tool call failed validation before
 * any side effect. After this many the model is stuck, not self-correcting, so
 * the turn stops instead of spending the remaining rounds on the same failure.
 */
export const MAX_INVALID_TOOL_ROUNDS = 3;
