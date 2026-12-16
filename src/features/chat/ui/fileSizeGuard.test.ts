import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { checkDirectorySizes } from '../../../../scripts/check-file-size.mjs';

const roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'orbit-size-'));
  roots.push(root);
  return root;
}

function file(root: string, name: string, lines: number): void {
  writeFileSync(join(root, name), 'x\n'.repeat(lines));
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('checkDirectorySizes', () => {
  it('passes under the limit and reports baseline equal, grown and shrunk', () => {
    const root = tempRoot();
    file(root, 'small.ts', 10);
    file(root, 'legacy.ts', 650);
    file(root, 'shrunk.ts', 550);
    file(root, 'ignored.test.ts', 700);

    const result = checkDirectorySizes({
      root,
      baseline: { 'legacy.ts': 650, 'shrunk.ts': 600 },
    });

    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.notes).toEqual([
      'shrunk.ts: 550 lines is below its 600-line baseline; lower it',
    ]);
    expect(result.files['ignored.test.ts']).toBeUndefined();
  });

  it('fails a new file above 600 and a baseline file that grew', () => {
    const root = tempRoot();
    file(root, 'big.ts', 601);
    file(root, 'legacy.ts', 651);

    const result = checkDirectorySizes({
      root,
      baseline: { 'legacy.ts': 650 },
    });

    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      'big.ts: 601 lines is above the 600-line hard limit',
      'legacy.ts: 651 lines is above its 650-line baseline',
    ]);
  });
});
