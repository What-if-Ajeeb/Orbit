import { BUDGET_WRAP_UP_NOTICE, type BudgetTracker } from '@/engine/agent-runtime/budgets';
import { estimateTokens } from '@/engine/hybrid-agent/context-engine';

export type PreflightReason = 'budget' | 'context_pressure' | null;

export type PreflightDecision = {
  /** True when this round must be a tools-disabled grace call. */
  wrapUp: boolean;
  reason: PreflightReason;
  /** Includes the wrap-up notice when one is injected. */
  requestTokens: number;
  notice: string | null;
  usage: Record<string, number>;
};

/**
 * Decide whether a model round may proceed normally or must wrap up.
 * Pure decision logic; the caller owns the model call and event emission.
 */
export function runTurnPreflight(input: {
  messages: { content: string }[];
  tracker: BudgetTracker;
  notice?: string;
}): PreflightDecision {
  const baseTokens = input.messages.reduce(
    (sum, message) => sum + estimateTokens(message.content),
    0
  );

  let wrapUp = false;
  let reason: PreflightReason = null;

  if (input.tracker.isWrapUpDue()) {
    wrapUp = input.tracker.consumeWrapUp();
    if (wrapUp) reason = 'budget';
  } else if (baseTokens >= input.tracker.limits.maxTokensIn) {
    // The assembled prompt would immediately exceed the input ceiling. Force
    // the single grace call instead of hard-failing and losing finished work.
    wrapUp = input.tracker.requestWrapUp();
    if (wrapUp) reason = 'context_pressure';
  }

  if (!wrapUp) input.tracker.assertActive();

  const notice = wrapUp ? input.notice ?? BUDGET_WRAP_UP_NOTICE : null;

  return {
    wrapUp,
    reason,
    requestTokens: baseTokens + (notice ? estimateTokens(notice) : 0),
    notice,
    usage: input.tracker.snapshot(),
  };
}
