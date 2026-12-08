import { describe, expect, it } from 'vitest';

import { BudgetTracker, resolveBudget } from '@/engine/agent-runtime/budgets';

describe('budget wrap-up', () => {
  it('is not due at the start of a turn', () => {
    const tracker = new BudgetTracker(resolveBudget({ maxToolCalls: 10 }));
    expect(tracker.isWrapUpDue()).toBe(false);
    expect(tracker.consumeWrapUp()).toBe(false);
  });

  it('fires once when a tracked dimension reaches 80 percent', () => {
    const tracker = new BudgetTracker(
      resolveBudget({ maxToolCalls: 10, maxWallMs: 60_000 }),
      1_000
    );

    for (let index = 0; index < 8; index += 1) tracker.consumeToolCall(1_000);

    expect(tracker.isWrapUpDue(1_000)).toBe(true);
    expect(tracker.consumeWrapUp(1_000)).toBe(true);
    expect(tracker.consumeWrapUp(1_000)).toBe(false);
  });

  it('fires on the wall-clock ratio without needing tool calls', () => {
    const tracker = new BudgetTracker(
      resolveBudget({ maxToolCalls: 20, maxWallMs: 10_000 }),
      0
    );

    expect(tracker.isWrapUpDue(7_999)).toBe(false);
    expect(tracker.isWrapUpDue(8_000)).toBe(true);
  });

  it('fires when input tokens approach the limit', () => {
    const tracker = new BudgetTracker(
      resolveBudget({ maxTokensIn: 1_000, maxWallMs: 60_000 }),
      0
    );

    tracker.consumeTokens(800, 0, 0);
    expect(tracker.consumeWrapUp(0)).toBe(true);
  });

  it('can force a wrap-up once for context pressure', () => {
    const tracker = new BudgetTracker(resolveBudget({ maxTokensIn: 1_000, maxWallMs: 60_000 }), 0);

    expect(tracker.requestWrapUp()).toBe(true);
    expect(tracker.requestWrapUp()).toBe(false);
    expect(() => tracker.consumeTokens(5_000, 0, 0)).not.toThrow();
  });

  it('allows one grace call past token and wall limits after wrap-up', () => {
    const tracker = new BudgetTracker(
      resolveBudget({ maxTokensIn: 1_000, maxTokensOut: 1_000, maxWallMs: 1_000 }),
      0
    );

    tracker.consumeTokens(800, 0, 0);
    expect(tracker.consumeWrapUp(0)).toBe(true);

    expect(() => tracker.consumeTokens(900, 0, 2_000)).not.toThrow();
    expect(() => tracker.consumeTokens(0, 5_000, 2_000)).not.toThrow();
    expect(tracker.usage.tokensIn).toBe(1_700);
    expect(tracker.usage.tokensOut).toBe(5_000);
  });
});
