/**
 * Keeps one final voice transcript from racing an active chat turn.
 * The transcript is queued, the old turn is stopped, and the queued text is
 * released only after the turn is no longer active.
 */
export class VoiceTurnGate {
  private pending: string | null = null;

  request(text: string, turnActive: boolean): 'send' | 'queued' {
    const clean = text.trim();

    if (!turnActive) {
      return 'send';
    }

    this.pending = this.pending ? `${this.pending} ${clean}` : clean;
    return 'queued';
  }

  hasPending(): boolean {
    return this.pending !== null;
  }

  /** Returns the queued utterance once the previous turn has settled. */
  takeOnSettle(turnActive: boolean): string | null {
    if (turnActive || this.pending === null) {
      return null;
    }

    const text = this.pending;
    this.pending = null;
    return text;
  }

  clear(): void {
    this.pending = null;
  }
}
