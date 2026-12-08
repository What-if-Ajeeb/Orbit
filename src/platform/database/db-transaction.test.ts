import { describe, expect, it, vi } from 'vitest';

import { runInTransaction } from '@/platform/database/db-transaction';
import { createTestDatabase } from '@/testing/node-sqlite';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function countedDb() {
  const db = createTestDatabase();
  const exec = db.execAsync.bind(db);
  const begins: string[] = [];
  const commits: string[] = [];
  const rollbacks: string[] = [];

  db.execAsync = vi.fn(async (sql: string) => {
    if (sql === 'BEGIN') begins.push(sql);
    if (sql === 'COMMIT') commits.push(sql);
    if (sql === 'ROLLBACK') rollbacks.push(sql);
    await exec(sql);
  });

  return { db, begins, commits, rollbacks };
}

describe('runInTransaction', () => {
  it('runs overlapping transactions in FIFO order', async () => {
    const { db, begins, commits } = countedDb();
    const gate = deferred();
    const order: string[] = [];

    const first = runInTransaction(db, async () => {
      order.push('first:start');
      await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 1, 'first');
      await gate.promise;
      order.push('first:end');
    });
    const second = runInTransaction(db, async () => {
      order.push('second:start');
      await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 2, 'second');
      order.push('second:end');
    });

    gate.resolve();
    await Promise.all([first, second]);

    expect(order).toEqual(['first:start', 'first:end', 'second:start', 'second:end']);
    expect(await db.getAllAsync('SELECT name FROM users ORDER BY id')).toEqual([
      { name: 'first' },
      { name: 'second' },
    ]);
    expect(begins).toHaveLength(2);
    expect(commits).toHaveLength(2);
    db.close();
  });

  it('rolls back a failure and does not block the queue', async () => {
    const { db, rollbacks, commits } = countedDb();

    const failed = runInTransaction(db, async () => {
      await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 1, 'bad');
      throw new Error('boom');
    });
    const next = runInTransaction(db, async () => {
      await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 2, 'good');
      return 'ok';
    });

    await expect(failed).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
    expect(await db.getAllAsync('SELECT name FROM users')).toEqual([{ name: 'good' }]);
    expect(rollbacks).toHaveLength(1);
    expect(commits).toHaveLength(1);
    db.close();
  });

  it('does not nest BEGIN when a transaction body calls a plain helper', async () => {
    const { db, begins, commits } = countedDb();

    const writeHelper = async () => {
      await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 2, 'helper');
    };

    await runInTransaction(db, async () => {
      await db.runAsync('INSERT INTO users (id, name) VALUES (?, ?)', 1, 'outer');
      await writeHelper();
    });

    expect(await db.getAllAsync('SELECT name FROM users ORDER BY id')).toEqual([
      { name: 'outer' },
      { name: 'helper' },
    ]);
    expect(begins).toHaveLength(1);
    expect(commits).toHaveLength(1);
    db.close();
  });
});
