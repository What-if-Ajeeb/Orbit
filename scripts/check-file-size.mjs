#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HARD_LIMIT = 600;
export const DEFAULT_ROOT = 'src/features/chat/ui';
export const DEFAULT_BASELINE = 'scripts/file-size-baseline.json';

const TEST_FILE = /\.(rn\.)?test\.(ts|tsx)$/;

function countLines(path) {
  const text = readFileSync(path, 'utf8');
  const parts = text.split('\n');
  return parts.length - (text.endsWith('\n') ? 1 : 0);
}

function walk(root, current = root, files = []) {
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const full = join(current, entry.name);

    if (entry.isDirectory()) {
      walk(root, full, files);
    } else if (
      entry.isFile() &&
      /\.(ts|tsx)$/.test(entry.name) &&
      !TEST_FILE.test(entry.name)
    ) {
      files.push(relative(root, full).split(sep).join('/'));
    }
  }

  return files;
}

/** Pure check over a path -> line-count map plus the baseline. */
export function evaluateFileSizes(files, baseline) {
  const failures = [];
  const notes = [];

  for (const [path, lines] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const base = baseline[path];

    if (base === undefined) {
      if (lines > HARD_LIMIT) {
        failures.push(`${path}: ${lines} lines is above the ${HARD_LIMIT}-line hard limit`);
      }
      continue;
    }

    if (lines > base) {
      failures.push(`${path}: ${lines} lines is above its ${base}-line baseline`);
    } else if (lines < base) {
      notes.push(`${path}: ${lines} lines is below its ${base}-line baseline; lower it`);
    }
  }

  return { failures, notes, ok: failures.length === 0 };
}

/** Reads a directory and checks its real line counts. */
export function checkDirectorySizes({ root, baseline }) {
  const files = Object.fromEntries(
    walk(root).map((path) => [path, countLines(join(root, path))])
  );

  return { ...evaluateFileSizes(files, baseline), files };
}

function main() {
  const root = resolve(DEFAULT_ROOT);
  const baselinePath = resolve(DEFAULT_BASELINE);
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const result = checkDirectorySizes({ root, baseline });

  for (const note of result.notes) {
    console.log(`note: ${note}`);
  }

  if (!result.ok) {
    for (const failure of result.failures) {
      console.error(`error: ${failure}`);
    }
    process.exit(1);
  }

  console.log(
    `size:check passed (${Object.keys(result.files).length} files, ${
      Object.keys(baseline).length
    } baseline)`
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    statSync(DEFAULT_BASELINE);
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
