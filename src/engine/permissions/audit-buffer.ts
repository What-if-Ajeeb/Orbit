/**
 * Bounded, write-behind queue for audit records.
 *
 * The permission hot path must not wait on SQLite, but an audit record may
 * never be lost either. Records leave the queue only after the writer resolved
 * for their batch: a failed batch goes back to the front of the queue in its
 * original order and is retried. `limit` bounds memory; when the queue is full,
 * `enqueue` returns false and the owner has to persist the record itself.
 */
export type AuditBatchWriter<T> = (batch: readonly T[]) => Promise<void>;

export type AuditBufferOptions<T> = {
  /** Maximum records held in memory. */
  limit: number;
  /** Records per writer call; the writer runs one transaction per call. */
  batchSize: number;
  /** Delay before a partial batch is written. */
  flushDelayMs: number;
  write: AuditBatchWriter<T>;
  /** Called when a batch fails; the batch stays queued for the next attempt. */
  onError?: (error: unknown, batch: readonly T[]) => void;
};

export class AuditBuffer<T> {
  private readonly options: AuditBufferOptions<T>;
  private queue: T[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private active: Promise<void> | null = null;

  constructor(options: AuditBufferOptions<T>) {
    this.options = {
      ...options,
      limit: Math.max(1, options.limit),
      batchSize: Math.max(1, options.batchSize),
      flushDelayMs: Math.max(0, options.flushDelayMs),
    };
  }

  get size(): number {
    return this.queue.length;
  }

  /**
   * Queues a record. Returns false when the buffer is full: the caller must
   * persist that record directly instead of dropping it.
   */
  enqueue(record: T): boolean {
    if (this.queue.length >= this.options.limit) {
      return false;
    }

    this.queue.push(record);

    if (this.queue.length >= this.options.batchSize) {
      void this.flush();
    } else {
      this.schedule();
    }

    return true;
  }

  /**
   * Last-resort append for a record that could not be written directly. It may
   * exceed `limit`, but only while the database is unreachable; discarding the
   * record instead would be worse.
   */
  forceEnqueue(record: T): void {
    this.queue.push(record);
    this.schedule();
  }

  /**
   * Writes everything queued, oldest first, one writer call per batch. Never
   * rejects: a failed batch is kept and retried after `flushDelayMs`.
   */
  flush(): Promise<void> {
    this.clearTimer();

    if (!this.active) {
      this.active = this.drain().finally(() => {
        this.active = null;
      });
    }

    return this.active;
  }

  private async drain(): Promise<void> {
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, this.options.batchSize);

      try {
        await this.options.write(batch);
      } catch (error) {
        // Put the batch back at the front so the retry keeps FIFO order.
        this.queue.unshift(...batch);

        try {
          this.options.onError?.(error, batch);
        } catch {
          // A failing error reporter must not break the retry.
        }

        this.schedule();
        return;
      }
    }
  }

  private schedule(): void {
    if (this.timer !== null || this.queue.length === 0) {
      return;
    }

    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.options.flushDelayMs);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
