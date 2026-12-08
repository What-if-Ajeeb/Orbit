import { afterEach, describe, expect, it, vi } from 'vitest';

import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

import {
  beginAgentTaskAttempt,
  createAgentTask,
  finishAgentTaskAttempt,
} from '@/engine/agent-runtime/task-manager';

vi.mock('expo-crypto', () => {
  let counter = 0;
  return { randomUUID: () => `attempt-uuid-${++counter}` };
});

let db: TestDatabase;

afterEach(() => {
  db?.close();
});

describe('persist-before-execute attempt lifecycle', () => {
  it('records a running attempt before the tool side effect', async () => {
    db = createTestDatabase();
    const task = await createAgentTask(db, { userId: 1, title: 'Send a message' });

    const attempt = await beginAgentTaskAttempt(db, {
      taskId: task.id,
      attempt: 1,
      toolName: 'send_message',
      startedAt: 1_000,
      traceId: 'trace-1',
      stepId: 'step-1',
      metadata: { phase: 'dispatch' },
    });

    expect(attempt.status).toBe('running');
    expect(attempt.finishedAt).toBeNull();
    expect(attempt.stepId).toBe('step-1');

    const row = db.raw
      .prepare('SELECT status, finished_at FROM agent_task_attempts WHERE id = ?')
      .get(attempt.id) as { status: string; finished_at: number | null };
    expect(row.status).toBe('running');
    expect(row.finished_at).toBeNull();
  });

  it('closes the same row with the verified outcome', async () => {
    db = createTestDatabase();
    const task = await createAgentTask(db, { userId: 1, title: 'Read a file' });
    const attempt = await beginAgentTaskAttempt(db, {
      taskId: task.id,
      attempt: 1,
      toolName: 'files_read',
    });

    const finished = await finishAgentTaskAttempt(db, {
      attemptId: attempt.id,
      status: 'success',
      durationMs: 42,
      verification: {
        verified: true,
        status: 'verified',
        reason: 'tool confirmed success',
        evidence: { source: 'tool' },
      },
      metadata: { policy: 'allow' },
    });

    expect(finished?.status).toBe('success');
    expect(finished?.durationMs).toBe(42);
    expect(finished?.verification?.verified).toBe(true);
    expect(finished?.metadata).toEqual({ policy: 'allow' });

    const count = db.raw
      .prepare('SELECT COUNT(*) AS count FROM agent_task_attempts WHERE task_id = ?')
      .get(task.id) as { count: number };
    expect(count.count).toBe(1);
  });

  it('returns null when the attempt no longer exists', async () => {
    db = createTestDatabase();
    await expect(
      finishAgentTaskAttempt(db, { attemptId: 'missing', status: 'failed' })
    ).resolves.toBeNull();
  });
});
