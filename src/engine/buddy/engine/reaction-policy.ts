/**
 * Global Buddy bubble pacing. In-memory only: resets on app resume and never
 * persists across restarts.
 */

export const BUDDY_GLOBAL_COOLDOWN_MS = 8_500;
export const BUDDY_RATE_LIMIT = 6;
export const BUDDY_RATE_WINDOW_MS = 60_000;

export type BuddyThrottleReason = 'fired' | 'cooldown' | 'typing';

export interface BuddyThrottleContext {
  typing: boolean;
  voiceActive: boolean;
  /** Addressed-by-name bubbles may skip the global gap. */
  bypassGlobal?: boolean;
}

const HIGH_FREQUENCY = new Set([
  'task_created',
  'task_started',
  'task_progress',
  'tool_started',
  'task_waiting',
  'agent_idle',
  'user_interaction',
]);

export class BuddyReactionThrottle {
  private lastFireAt = 0;
  private fireTimes: number[] = [];

  allow(
    event: { type: string },
    now = Date.now(),
    context: BuddyThrottleContext = { typing: false, voiceActive: false }
  ): BuddyThrottleReason {
    if (context.typing || context.voiceActive) return 'typing';

    while (this.fireTimes.length > 0 && this.fireTimes[0]! <= now - BUDDY_RATE_WINDOW_MS) {
      this.fireTimes.shift();
    }

    // Name-addressed bubbles skip the global gap so a direct call is not
    // swallowed, but still count toward the per-minute cap.
    const bypass = context.bypassGlobal === true;
    if (!bypass && this.lastFireAt > 0 && now - this.lastFireAt < BUDDY_GLOBAL_COOLDOWN_MS) {
      return 'cooldown';
    }

    // The per-minute cap still applies to every bubbled event; routine
    // high-frequency observations are capped even more tightly by the existing
    // per-scope cooldown layer before reaching this throttle.
    if (this.fireTimes.length >= BUDDY_RATE_LIMIT) {
      return 'cooldown';
    }

    this.lastFireAt = now;
    this.fireTimes.push(now);
    void HIGH_FREQUENCY;
    void event;
    return 'fired';
  }

  reset(): void {
    this.lastFireAt = 0;
    this.fireTimes = [];
  }
}
