import { describe, expect, it } from 'vitest';

import { BudgetTracker, resolveBudget } from '@/engine/agent-runtime/budgets';

import { runTurnPreflight } from '@/engine/hybrid-agent/turn-preflight-gate';

function tracker(overrides: Parameters<typeof resolveBudget>[0] = {}): BudgetTracker {
  return new BudgetTracker(resolveBudget(overrides), Date.now());
}

describe('turn preflight gate', () => {
  it('proceeds normally with a small prompt', () => {
    const result = runTurnPreflight({
      messages: [{ content: 'hello' }],
      tracker: tracker({ maxTokensIn: 1_000 }),
    });

    expect(result.wrapUp).toBe(false);
    expect(result.reason).toBeNull();
    expect(result.notice).toBeNull();
    expect(result.requestTokens).toBe(2);
  });

  it('wraps up at the budget ratio and includes the notice tokens', () => {
    const budget = tracker({ maxToolCalls: 10, maxTokensIn: 10_000 });
    for (let index = 0; index < 8; index += 1) budget.consumeToolCall(0);

    const result = runTurnPreflight({
      messages: [{ content: 'hello' }],
      tracker: budget,
    });

    expect(result.wrapUp).toBe(true);
    expect(result.reason).toBe('budget');
    expect(result.notice).toContain('Budget check');
    expect(result.requestTokens).toBeGreaterThan(2);
    expect(result.usage.toolCalls).toBe(8);
  });

  it('forces a wrap-up when the assembled prompt would exceed the input ceiling', () => {
    const budget = tracker({ maxTokensIn: 1_000, maxWallMs: 60_000 });

    const result = runTurnPreflight({
      messages: [{ content: 'x'.repeat(5_000) }],
      tracker: budget,
    });

    expect(result.wrapUp).toBe(true);
    expect(result.reason).toBe('context_pressure');
    expect(result.requestTokens).toBeGreaterThan(1_000);
    expect(() => budget.consumeTokens(result.requestTokens, 0, 0)).not.toThrow();
  });

  it('does not inject a second grace call', () => {
    const budget = tracker({ maxTokensIn: 1_000, maxWallMs: 60_000 });

    expect(runTurnPreflight({ messages: [{ content: 'x'.repeat(5_000) }], tracker: budget }).wrapUp).toBe(true);
    expect(runTurnPreflight({ messages: [{ content: 'x'.repeat(5_000) }], tracker: budget }).wrapUp).toBe(false);
  });
});
