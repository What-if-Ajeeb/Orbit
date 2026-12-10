import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuditBuffer } from '@/engine/permissions/audit-buffer';
import { PermissionManager } from '@/engine/permissions/manager';
import { PermissionStore, type PermissionAuditInput } from '@/engine/permissions/store';
import { migrateDbIfNeeded } from '@/platform/database/db';
import { openTestDatabase, type TestDatabase } from '@/testing/node-sqlite';

vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-audit-test' }));

let db: TestDatabase;
let manager: PermissionManager;

beforeEach(async () => {
  // Fake timers keep the buffer's background flush from racing the assertions.
  vi.useFakeTimers();
  db = openTestDatabase();
  await migrateDbIfNeeded(db, { loadLegacyPinnedPluginIds: async () => [] });
  await db.runAsync(
    `INSERT INTO users (id, name, email, password_hash, password_salt, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    1,
    'Test user',
    'test@example.com',
    'hash',
    'salt',
    Date.now()
  );
  manager = new PermissionManager();
  manager.attach(db);
  // Waits for the manager's bootstrap so the test owns the connection.
  await manager.getDashboard(1);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  db.close();
});

async function auditRows(): Promise<string[]> {
  const rows = await db.getAllAsync<{ detail: string }>(
    'SELECT detail FROM permission_audit ORDER BY id'
  );

  return rows.map((row) => row.detail);
}

describe('PermissionManager audit batching', () => {
  it('writes a whole batch of recordAudit calls in one transaction', async () => {
    const exec = vi.spyOn(db, 'execAsync');
    const details = ['one', 'two', 'three', 'four', 'five'];

    const writes = details.map((detail, index) =>
      manager.recordAudit({
        userId: 1,
        event: 'execution_authorized',
        detail,
        createdAt: 1000 + index,
      })
    );
    await Promise.all(writes);
    await manager.flushAudit();

    expect(exec.mock.calls.filter(([sql]) => sql === 'BEGIN')).toHaveLength(1);
    expect(exec.mock.calls.filter(([sql]) => sql === 'COMMIT')).toHaveLength(1);
    await expect(auditRows()).resolves.toEqual(details);
  });

  it('writes decision-path audits before the call resolves', async () => {
    await manager.resumeAgent(1, 'agent-x');

    const rows = await db.getAllAsync<{ event: string; detail: string }>(
      'SELECT event, detail FROM permission_audit ORDER BY id'
    );

    expect(rows).toEqual([
      { event: 'agent_resumed', detail: 'The user resumed this agent.' },
    ]);
  });

  it('returns from recordAudit before the database write finishes', async () => {
    const originalRun = db.runAsync.bind(db);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });

    vi.spyOn(db, 'runAsync').mockImplementation(async (sql, ...params) => {
      if (sql.includes('INSERT INTO permission_audit')) {
        markStarted();
        await gate;
      }
      return originalRun(sql, ...params);
    });

    // A full batch starts a flush while the first insert is blocked.
    const writes = Array.from({ length: 32 }, (_, index) =>
      manager.recordAudit({
        userId: 1,
        event: 'execution_authorized',
        detail: `r${index}`,
        createdAt: index,
      })
    );

    await started;
    await expect(Promise.all(writes)).resolves.toHaveLength(32);
    await expect(auditRows()).resolves.toEqual([]);

    release();
    await manager.flushAudit();
    await expect(auditRows()).resolves.toHaveLength(32);
  });

  it('keeps a failed batch and writes it on the next flush', async () => {
    const originalRun = db.runAsync.bind(db);
    let failNext = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.spyOn(db, 'runAsync').mockImplementation(async (sql, ...params) => {
      if (failNext && sql.includes('INSERT INTO permission_audit')) {
        failNext = false;
        throw new Error('disk I/O error');
      }
      return originalRun(sql, ...params);
    });

    await manager.recordAudit({
      userId: 1,
      event: 'execution_authorized',
      detail: 'kept',
      createdAt: 1,
    });
    await manager.flushAudit();

    expect(warn).toHaveBeenCalled();
    await expect(auditRows()).resolves.toEqual([]);

    await manager.flushAudit();

    await expect(auditRows()).resolves.toEqual(['kept']);
  });

  it('keeps per-agent order when records interleave', async () => {
    const entries = [
      { agentId: 'alpha', detail: 'a1' },
      { agentId: 'beta', detail: 'b1' },
      { agentId: 'alpha', detail: 'a2' },
      { agentId: 'beta', detail: 'b2' },
    ];

    for (const entry of entries) {
      await manager.recordAudit({
        userId: 1,
        agentId: entry.agentId,
        event: 'execution_authorized',
        detail: entry.detail,
      });
    }
    await manager.flushAudit();

    const rows = await db.getAllAsync<{ agent_id: string; detail: string }>(
      'SELECT agent_id, detail FROM permission_audit ORDER BY id'
    );

    expect(rows.filter((row) => row.agent_id === 'alpha').map((row) => row.detail)).toEqual([
      'a1',
      'a2',
    ]);
    expect(rows.filter((row) => row.agent_id === 'beta').map((row) => row.detail)).toEqual([
      'b1',
      'b2',
    ]);
  });

  it('falls back to a direct write when the buffer is full, losing nothing', async () => {
    const store = new PermissionStore(db);
    const batches: PermissionAuditInput[][] = [];
    let failNext = true;
    const buffer = new AuditBuffer<PermissionAuditInput>({
      limit: 1,
      batchSize: 10,
      flushDelayMs: 60_000,
      write: async (batch) => {
        if (failNext) {
          failNext = false;
          throw new Error('database is busy');
        }
        batches.push([...batch]);
      },
    });
    const overflowManager = new PermissionManager();
    Object.assign(overflowManager, { store, auditBuffer: buffer });

    await overflowManager.recordAudit({
      userId: 1,
      event: 'execution_authorized',
      detail: 'first',
      createdAt: 1,
    });
    await overflowManager.recordAudit({
      userId: 1,
      event: 'execution_authorized',
      detail: 'second',
      createdAt: 2,
    });

    // The flush failed and the queue stayed full, so the second record was
    // written directly instead of being dropped.
    await expect(auditRows()).resolves.toEqual(['second']);
    expect(buffer.size).toBe(1);

    await overflowManager.flushAudit();

    expect(batches).toEqual([[expect.objectContaining({ detail: 'first' })]]);
    expect(buffer.size).toBe(0);
  });
});
