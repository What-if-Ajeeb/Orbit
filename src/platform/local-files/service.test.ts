import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createLocalFile,
  createLocalFolder,
  editLocalFile,
  moveLocal,
  organizeLocal,
  parentOf,
  readLocalFile,
  renameLocal,
  saveLocalFile,
  searchLocalFiles,
  utf8ByteLength,
} from '@/platform/local-files/service';
import { generateLocalReport } from '@/platform/local-files/reports';

type Entry = {
  kind: 'file' | 'folder';
  content: string;
  modifiedAt: number;
};

const mocks = vi.hoisted(() => {
  const root = 'file:///documents';
  const cache = 'file:///cache';
  const entries = new Map<string, Entry>();

  function normalize(uri: string): string {
    return uri.replace(/\/+$/, '');
  }

  function join(...parts: string[]): string {
    const [first, ...rest] = parts;

    if (first === undefined) return '';

    return normalize(first) + (rest.length ? `/${rest.map((part) => part.replace(/^\/+/, '')).join('/')}` : '');
  }

  function parent(uri: string): string {
    const clean = normalize(uri);
    const index = clean.lastIndexOf('/');
    return index <= 0 ? clean : clean.slice(0, index);
  }

  function info(uri: string): { exists: boolean; isDirectory: boolean } {
    const entry = entries.get(normalize(uri));
    return { exists: Boolean(entry), isDirectory: entry?.kind === 'folder' };
  }

  function setFile(uri: string, content: string): void {
    const clean = normalize(uri);
    const segments = clean.split('/');

    for (let index = 4; index < segments.length; index += 1) {
      const folder = segments.slice(0, index).join('/');
      if (!entries.has(folder)) {
        entries.set(folder, { kind: 'folder', content: '', modifiedAt: 1_000 });
      }
    }

    entries.set(clean, { kind: 'file', content, modifiedAt: 2_000 });
  }

  function setFolder(uri: string): void {
    entries.set(normalize(uri), { kind: 'folder', content: '', modifiedAt: 1_000 });
  }

  function list(uri: string): { uri: string; kind: 'file' | 'folder' }[] {
    const base = normalize(uri);
    const prefix = `${base}/`;
    const out: { uri: string; kind: 'file' | 'folder' }[] = [];

    for (const [key, entry] of entries) {
      if (!key.startsWith(prefix)) continue;
      if (key.slice(prefix.length).includes('/')) continue;
      out.push({ uri: key, kind: entry.kind });
    }

    return out;
  }

  function moveSubtree(from: string, to: string): void {
    const source = normalize(from);
    const target = normalize(to);

    for (const [key, entry] of [...entries]) {
      if (key === source || key.startsWith(`${source}/`)) {
        entries.delete(key);
        entries.set(target + key.slice(source.length), entry);
      }
    }
  }

  return {
    root,
    cache,
    entries,
    normalize,
    join,
    parent,
    info,
    setFile,
    setFolder,
    list,
    moveSubtree,
  };
});

vi.mock('expo-file-system', () => {
  class FakeFile {
    uri: string;

    constructor(base: string | { uri: string }, name?: string) {
      const baseUri = typeof base === 'string' ? base : base.uri;
      this.uri = mocks.normalize(name ? mocks.join(baseUri, name) : baseUri);
    }

    get name(): string {
      return this.uri.split('/').pop() ?? '';
    }

    get size(): number {
      return new TextEncoder().encode(mocks.entries.get(this.uri)?.content ?? '').length;
    }

    get type(): string {
      return this.name.endsWith('.md') ? 'text/markdown' : 'text/plain';
    }

    get modificationTime(): number | null {
      return mocks.entries.get(this.uri)?.modifiedAt ?? null;
    }

    get exists(): boolean {
      return mocks.entries.get(this.uri)?.kind === 'file';
    }

    get parentDirectory(): { uri: string } {
      return { uri: mocks.parent(this.uri) };
    }

    async text(): Promise<string> {
      const entry = mocks.entries.get(this.uri);
      if (!entry || entry.kind !== 'file') throw new Error(`Missing file: ${this.uri}`);
      return entry.content;
    }

    async digest(): Promise<string> {
      const entry = mocks.entries.get(this.uri);
      if (!entry) throw new Error(`Missing file: ${this.uri}`);
      return `sha256:${entry.content.length}`;
    }

    create(): void {
      mocks.setFile(this.uri, '');
    }

    writeSync(content: string): void {
      const entry = mocks.entries.get(this.uri);
      if (!entry || entry.kind !== 'file') throw new Error(`Missing file: ${this.uri}`);
      entry.content = content;
      entry.modifiedAt = 2_000;
    }

    delete(): void {
      if (!mocks.entries.delete(this.uri)) throw new Error(`Missing file: ${this.uri}`);
    }

    rename(newName: string): void {
      mocks.moveSubtree(this.uri, mocks.join(mocks.parent(this.uri), newName));
    }

    move(destination: { uri: string }): void {
      mocks.moveSubtree(this.uri, destination.uri);
    }

    moveSync(destination: { uri: string }): void {
      mocks.moveSubtree(this.uri, destination.uri);
    }
  }

  class FakeDirectory {
    uri: string;

    constructor(base: string | { uri: string }, name?: string) {
      const baseUri = typeof base === 'string' ? base : base.uri;
      this.uri = mocks.normalize(name === '..' ? mocks.parent(baseUri) : name ? mocks.join(baseUri, name) : baseUri);
    }

    get name(): string {
      return this.uri.split('/').pop() ?? '';
    }

    get size(): number {
      return 0;
    }

    get exists(): boolean {
      return mocks.entries.get(this.uri)?.kind === 'folder';
    }

    info(): { exists: boolean; isDirectory: boolean; modificationTime: number | null } {
      const entry = mocks.entries.get(this.uri);
      return { exists: Boolean(entry), isDirectory: entry?.kind === 'folder', modificationTime: entry?.modifiedAt ?? null };
    }

    list(): (FakeFile | FakeDirectory)[] {
      return mocks.list(this.uri).map((entry) =>
        entry.kind === 'folder' ? new FakeDirectory(entry.uri) : new FakeFile(entry.uri)
      );
    }

    create(options: { intermediates?: boolean; idempotent?: boolean } = {}): void {
      if (this.exists) {
        if (options.idempotent) return;
        throw new Error(`Folder exists: ${this.uri}`);
      }

      if (options.intermediates) {
        const segments = this.uri.split('/');

        for (let index = 4; index <= segments.length; index += 1) {
          const folder = segments.slice(0, index).join('/');
          if (!mocks.entries.has(folder)) mocks.setFolder(folder);
        }

        return;
      }

      if (!mocks.entries.get(mocks.parent(this.uri))?.kind) {
        throw new Error(`Missing parent: ${this.uri}`);
      }

      mocks.setFolder(this.uri);
    }

    rename(newName: string): void {
      mocks.moveSubtree(this.uri, mocks.join(mocks.parent(this.uri), newName));
    }

    move(destination: { uri: string }): void {
      mocks.moveSubtree(this.uri, destination.uri);
    }
  }

  return {
    Paths: {
      document: { uri: mocks.root },
      cache: { uri: mocks.cache },
      join: (...parts: string[]) => mocks.join(...parts),
      info: (uri: string) => mocks.info(uri),
    },
    File: FakeFile,
    Directory: FakeDirectory,
  };
});

beforeEach(() => {
  mocks.entries.clear();
  mocks.setFolder(mocks.root);
  mocks.setFolder(mocks.cache);
});

describe('local file service', () => {
  it('creates nested files, reads them, and returns real evidence', async () => {
    const created = await createLocalFile({
      path: 'reports/day.md',
      content: '# Day',
    });

    expect(created.evidence.operation).toBe('create');
    expect(created.evidence.exists).toBe(true);
    expect(created.evidence.uri).toBe('file:///documents/reports/day.md');
    expect(created.ref.sha256).toBe('sha256:5');

    const read = await readLocalFile('reports/day.md');
    expect(read.content).toBe('# Day');
    expect(read.truncated).toBe(false);
  });

  it('rejects conflicts unless overwrite is explicit', async () => {
    await createLocalFile({ path: 'a.txt', content: 'one' });
    await expect(createLocalFile({ path: 'a.txt', content: 'two' })).rejects.toMatchObject({
      kind: 'conflict',
    });

    const overwritten = await createLocalFile({ path: 'a.txt', content: 'two', overwrite: true });
    expect(overwritten.ref.size).toBe(3);
    expect((await readLocalFile('a.txt')).content).toBe('two');
  });

  it('truncates reads beyond the character cap', async () => {
    await createLocalFile({ path: 'big.txt', content: 'x'.repeat(20_005) });
    const read = await readLocalFile('big.txt');

    expect(read.truncated).toBe(true);
    expect(read.content).toHaveLength(20_000);
  });

  it('edits first/all matches and fails honestly when old text is absent', async () => {
    await createLocalFile({ path: 'a.txt', content: 'one one' });

    const first = await editLocalFile({ uri: 'a.txt', old: 'one', new: 'two' });
    expect(first.ref.size).toBe(7);
    expect(first.evidence.details.replacements).toBe(1);
    expect((await readLocalFile('a.txt')).content).toBe('two one');

    const all = await editLocalFile({ uri: 'a.txt', old: 'one', new: 'three', replaceAll: true });
    expect(all.evidence.details.replacements).toBe(1);
    expect((await readLocalFile('a.txt')).content).toBe('two three');

    await expect(editLocalFile({ uri: 'a.txt', old: 'missing', new: 'x' })).rejects.toMatchObject({
      kind: 'conflict',
    });
  });

  it('saves atomically without leaving a temp file', async () => {
    const saved = await saveLocalFile({ uri: 'atomic.txt', content: 'final' });

    expect(saved.evidence.operation).toBe('save');
    expect(saved.evidence.details.bytes).toBe(5);
    expect((await readLocalFile('atomic.txt')).content).toBe('final');
    expect(mocks.entries.has('file:///documents/.atomic.txt.orbit-tmp')).toBe(false);
  });

  it('reports UTF-8 byte counts for non-ASCII saves', async () => {
    const saved = await saveLocalFile({ uri: 'unicode.txt', content: '😀é' });

    expect(saved.evidence.details.bytes).toBe(6);
    expect(saved.ref.size).toBe(6);
  });

  it('renames files and folders within the approved root', async () => {
    await createLocalFile({ path: 'a.txt', content: 'a' });

    const renamed = await renameLocal({ uri: 'a.txt', newName: 'b.txt' });
    expect(renamed.ref.uri).toBe('file:///documents/b.txt');
    expect(renamed.evidence.movedFrom).toBe('file:///documents/a.txt');
    expect((await readLocalFile('b.txt')).content).toBe('a');

    await createLocalFolder({ path: 'old-folder' });
    const folder = await renameLocal({ uri: 'old-folder', newName: 'new-folder' });
    expect(folder.ref.kind).toBe('folder');
    expect(folder.ref.uri).toBe('file:///documents/new-folder');
  });

  it('moves files into folders and explicit paths', async () => {
    await createLocalFile({ path: 'a.txt', content: 'a' });
    await createLocalFolder({ path: 'archive' });

    const moved = await moveLocal({ uri: 'a.txt', destination: 'archive' });
    expect(moved.ref.uri).toBe('file:///documents/archive/a.txt');
    expect((await readLocalFile('archive/a.txt')).content).toBe('a');

    await expect(moveLocal({ uri: 'archive/a.txt', destination: 'archive/a.txt' })).rejects.toMatchObject({
      kind: 'conflict',
    });
  });

  it('organizes a file into a created destination folder', async () => {
    await createLocalFile({ path: 'note.md', content: 'note' });

    const organized = await organizeLocal({ uri: 'note.md', destinationFolder: 'notes/2026' });
    expect(organized.ref.uri).toBe('file:///documents/notes/2026/note.md');
    expect((await readLocalFile('notes/2026/note.md')).content).toBe('note');
  });

  it('searches recursively with an honest limit', async () => {
    await createLocalFile({ path: 'a/report.md', content: 'a' });
    await createLocalFile({ path: 'b/report.md', content: 'b' });
    await createLocalFile({ path: 'b/other.txt', content: 'c' });

    const found = await searchLocalFiles({ query: 'report' });
    expect(found.matches.map((match) => match.name)).toEqual(['report.md', 'report.md']);
    expect(found.truncated).toBe(false);

    const limited = await searchLocalFiles({ query: 'report', limit: 1 });
    expect(limited.matches).toHaveLength(1);
    expect(limited.truncated).toBe(true);
  });

  it('refuses arbitrary roots instead of escaping to the file system', async () => {
    await expect(searchLocalFiles({ root: 'file:///etc' })).rejects.toMatchObject({
      kind: 'not_approved',
    });
    await expect(readLocalFile('file:///etc/passwd', 'file:///etc')).rejects.toMatchObject({
      kind: 'not_approved',
    });
    await expect(createLocalFile({ root: '/etc', path: 'x', content: 'x' })).rejects.toMatchObject({
      kind: 'not_approved',
    });
  });

  it('accepts approved root names and reports the matching root kind', async () => {
    const created = await createLocalFile({
      root: 'orbit_cache',
      path: 'scratch.txt',
      content: 'cache',
    });

    expect(created.ref.uri).toBe('file:///cache/scratch.txt');
    expect(created.evidence.root).toBe('orbit_cache');
  });

  it('measures UTF-8 bytes, not code units', () => {
    expect(utf8ByteLength('a')).toBe(1);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('😀')).toBe(4);
  });

  it('computes a one-segment parent', () => {
    expect(parentOf('file:///documents/a/b.txt')).toBe('file:///documents/a');
    expect(parentOf('file:///documents/a')).toBe('file:///documents');
  });

  it('generates a local Markdown report with local sources only', async () => {
    const report = await generateLocalReport({
      path: 'reports/summary.md',
      title: 'Summary',
      body: 'Body text',
      generatedAt: Date.UTC(2026, 0, 2),
    });

    expect(report.evidence.operation).toBe('report');
    expect(report.markdown).toContain('# Summary');
    expect(report.markdown).toContain('Generated: 2026-01-02T00:00:00.000Z');
    expect(report.markdown).toContain('Body text');
    expect((await readLocalFile('reports/summary.md')).content).toBe(report.markdown);
  });
});
