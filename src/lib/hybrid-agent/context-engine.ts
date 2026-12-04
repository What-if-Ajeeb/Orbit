import type { RuntimeHistoryItem } from '../agent-runtime/types';
import { compactHistory, type ContextCompactionResult } from '../hermes/context-compression';

/** Rough token estimate; no model call. */
export function estimateTokensRough(text: string): number {
  return Math.ceil((text ?? '').length / 4);
}

/** Same estimate used for runtime budget accounting (never zero). */
export function estimateTokens(text: string): number {
  return Math.max(1, estimateTokensRough(text));
}

export function withinTokenBudget(text: string, maxTokens: number): boolean {
  return estimateTokensRough(text) <= maxTokens;
}

/** Reuse existing `compactHistory`; no second runtime. */
export function compactContext(
  items: RuntimeHistoryItem[],
  options?: Parameters<typeof compactHistory>[1]
): ContextCompactionResult {
  return compactHistory(items, options);
}
