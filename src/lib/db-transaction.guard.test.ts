import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = path.resolve(process.cwd(), 'src');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    if (!entry.isFile()) return [];
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

function isExcluded(file: string): boolean {
  const relative = path.relative(SRC, file).replaceAll('\\', '/');

  return (
    relative === 'lib/db-transaction.ts' ||
    relative.endsWith('.test.ts') ||
    relative.endsWith('.test.tsx') ||
    relative.startsWith('testing/') ||
    relative.startsWith('lib/testing/')
  );
}

/**
 * All SQLite writes that need a transaction must go through runInTransaction.
 * A raw BEGIN/COMMIT bypasses the per-connection FIFO queue and collides with
 * chat persistence on device.
 */
describe('transaction queue guard', () => {
  it('has no raw transaction calls outside the queue and tests', () => {
    const offenders: string[] = [];

    for (const file of sourceFiles(SRC)) {
      if (isExcluded(file)) continue;
      const source = readFileSync(file, 'utf8');
      const relative = path.relative(SRC, file).replaceAll('\\', '/');

      if (/withTransactionAsync\s*\(/.test(source)) {
        offenders.push(`${relative}: withTransactionAsync(`);
      }
      if (/execAsync\(\s*['"]BEGIN['"]\s*\)/.test(source)) {
        offenders.push(`${relative}: execAsync('BEGIN')`);
      }
    }

    expect(offenders).toEqual([]);
  });
});
