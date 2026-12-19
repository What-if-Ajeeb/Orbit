import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const KOTLIN =
  'node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/uimanager/ReactAccessibilityDelegate.kt';
const TYPES =
  'node_modules/react-native/types_generated/Libraries/Components/View/ViewAccessibility.d.ts';

function androidRoles(): string[] {
  const source = readFileSync(join(ROOT, KOTLIN), 'utf8');
  const block = /public enum class AccessibilityRole \{([\s\S]*?)\n  \}/.exec(source)?.[1];

  if (!block) {
    throw new Error('Could not read the Android AccessibilityRole enum.');
  }

  return [...block.matchAll(/^\s{4}([A-Z][A-Z0-9_]*)[,;]?$/gm)].map((match) =>
    match[1].toLowerCase()
  );
}

function typedRoles(): string[] {
  const source = readFileSync(join(ROOT, TYPES), 'utf8');
  const union = /export type AccessibilityRole =([\s\S]*?);/.exec(source)?.[1] ?? '';
  return [...union.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);

    if (statSync(full).isDirectory()) {
      sourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      out.push(full);
    }
  }

  return out;
}

describe('accessibilityRole guard', () => {
  it('derives Android roles from the installed React Native sources', () => {
    const android = androidRoles();
    const typed = typedRoles();

    expect(android).toContain('summary');
    expect(android).not.toContain('group');
    expect(typed).toEqual(expect.arrayContaining(android));
  });

  it('uses only Android-valid roles in source literals', () => {
    const valid = new Set(androidRoles());
    const offenders: string[] = [];
    const literal = /(?:accessibilityRole)\s*=\s*["']([^"']+)["']/g;
    const jsxRole = /(?<![A-Za-z_])role\s*=\s*["']([^"']+)["']/g;

    for (const file of sourceFiles(join(ROOT, 'src'))) {
      const isTsx = file.endsWith('.tsx');
      const lines = readFileSync(file, 'utf8').split('\n');

      lines.forEach((line, index) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;

        for (const match of line.matchAll(literal)) {
          if (!valid.has(match[1])) {
            offenders.push(`${relative(ROOT, file)}:${index + 1} accessibilityRole ${match[1]}`);
          }
        }

        if (isTsx) {
          for (const match of line.matchAll(jsxRole)) {
            if (!valid.has(match[1])) {
              offenders.push(`${relative(ROOT, file)}:${index + 1} role ${match[1]}`);
            }
          }
        }
      });
    }

    expect(offenders).toEqual([]);
  }, 20_000);
});
