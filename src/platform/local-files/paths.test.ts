import { describe, expect, it, vi } from 'vitest';

import {
  approvedLocalRoot,
  localRootKind,
  localSafetyRoot,
  normalizeRelativePath,
  safeFileName,
} from '@/platform/local-files/paths';

vi.mock('expo-file-system', () => ({
  Paths: {
    document: { uri: 'file:///doc' },
    cache: { uri: 'file:///cache' },
    join: (...a: string[]) => a.join('/'),
    info: () => ({ exists: false, isDirectory: false }),
  },
}));

describe('local file path validation', () => {
  it('rejects absolute paths and escapes', () => {
    expect(() => normalizeRelativePath('/etc/passwd')).toThrow();
    expect(() => normalizeRelativePath('~/secret')).toThrow();
    expect(() => normalizeRelativePath('C:\\windows\\system32')).toThrow();
    expect(() => normalizeRelativePath('file:///etc/passwd')).toThrow();
    expect(() => normalizeRelativePath('content://x')).toThrow();
    expect(() => normalizeRelativePath('../escape')).toThrow();
    expect(() => normalizeRelativePath('a/../../b')).toThrow();
  });

  it('normalizes safe relative paths', () => {
    expect(normalizeRelativePath('a/./b')).toBe('a/b');
    expect(normalizeRelativePath('a\\b')).toBe('a/b');
    expect(normalizeRelativePath('reports/day.md')).toBe('reports/day.md');
  });

  it('rejects unsafe names', () => {
    expect(() => safeFileName('../x')).toThrow();
    expect(() => safeFileName('a/b')).toThrow();
    expect(() => safeFileName('a\\b')).toThrow();
    expect(() => safeFileName('')).toThrow();
    expect(safeFileName('notes.md')).toBe('notes.md');
  });

  it('allows only named or canonical approved roots', () => {
    expect(approvedLocalRoot()).toBe('file:///doc');
    expect(approvedLocalRoot('orbit_document')).toBe('file:///doc');
    expect(approvedLocalRoot('orbit_cache')).toBe('file:///cache');
    expect(approvedLocalRoot(localSafetyRoot())).toBe('file:///doc/orbit-safety');
    expect(approvedLocalRoot('file:///doc')).toBe('file:///doc');

    for (const rejected of ['file:///etc', '/etc', 'content://other/tree']) {
      let kind: string | undefined;
      try {
        approvedLocalRoot(rejected);
      } catch (error) {
        kind = (error as { kind?: string }).kind;
      }
      expect(kind).toBe('not_approved');
    }

    expect(localRootKind('file:///cache')).toBe('orbit_cache');
  });
});
