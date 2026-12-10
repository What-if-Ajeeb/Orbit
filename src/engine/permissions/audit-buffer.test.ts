import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AuditBuffer,
  type AuditBufferOptions,
} from '@/engine/permissions/audit-buffer';

function makeBuffer(overrides: Partial<AuditBufferOptions<string>> = {}) {
  const batches: string[][] = [];
  const buffer = new AuditBuffer<string>({
    limit: 16,
    batchSize: 4,
    flushDelayMs: 50,
    write: async (batch) => {
      batches.push([...batch]);
    },
    ...overrides,
  });

  return { buffer, batches };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AuditBuffer', () => {
  it('writes N queued records as one batch', async () => {
    const { buffer, batches } = makeBuffer({ batchSize: 100 });

    for (const record of ['a', 'b', 'c']) {
      expect(buffer.enqueue(record)).toBe(true);
    }

    expect(batches).toEqual([]);
    await buffer.flush();
    expect(batches).toEqual([['a', 'b', 'c']]);
    expect(buffer.size).toBe(0);
  });

  it('flushes automatically when a batch fills', async () => {
    const { buffer, batches } = makeBuffer({ batchSize: 2 });

    buffer.enqueue('a');
    buffer.enqueue('b');

    await vi.waitFor(() => expect(batches).toEqual([['a', 'b']]));
  });

  it('flushes a partial batch after the delay', async () => {
    vi.useFakeTimers();
    const { buffer, batches } = makeBuffer({ batchSize: 10, flushDelayMs: 50 });

    buffer.enqueue('a');
    await vi.advanceTimersByTimeAsync(49);
    expect(batches).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(batches).toEqual([['a']]);
  });

  it('reports a full queue instead of accepting a record it cannot hold', () => {
    const { buffer } = makeBuffer({ limit: 2, batchSize: 100 });

    expect(buffer.enqueue('a')).toBe(true);
    expect(buffer.enqueue('b')).toBe(true);
    expect(buffer.enqueue('c')).toBe(false);
    expect(buffer.size).toBe(2);
  });

  it('keeps a failed batch for a retry, reports it, and writes it exactly once', async () => {
    const onError = vi.fn();
    const batches: string[][] = [];
    let failNext = true;
    const { buffer } = makeBuffer({
      batchSize: 100,
      onError,
      write: async (batch) => {
        if (failNext) {
          failNext = false;
          throw new Error('database is busy');
        }
        batches.push([...batch]);
      },
    });

    buffer.enqueue('a');
    buffer.enqueue('b');
    await buffer.flush();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(batches).toEqual([]);
    expect(buffer.size).toBe(2);

    await buffer.flush();

    expect(batches).toEqual([['a', 'b']]);
    expect(buffer.size).toBe(0);
  });

  it('preserves FIFO order across batches', async () => {
    const { buffer, batches } = makeBuffer({ batchSize: 2, limit: 100 });

    for (const record of ['a', 'b', 'c', 'd', 'e']) {
      buffer.enqueue(record);
    }

    await buffer.flush();
    expect(batches).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
  });

  it('keeps a record that could not be written directly', () => {
    const { buffer } = makeBuffer({ limit: 1, batchSize: 100 });

    buffer.enqueue('a');
    buffer.forceEnqueue('b');

    expect(buffer.size).toBe(2);
  });

  it('does not wait for a slow write before enqueue returns', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { buffer } = makeBuffer({ batchSize: 1, write: () => gate });

    expect(buffer.enqueue('a')).toBe(true);
    // The batch is in flight, so it left the queue; enqueue never awaited it.
    expect(buffer.size).toBe(0);

    release();
    await buffer.flush();
  });
});
