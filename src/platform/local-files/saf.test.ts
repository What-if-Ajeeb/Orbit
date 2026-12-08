import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';
import {
  createSafFolder,
  getSafGrant,
  listSafDirectory,
  listSafGrants,
  pickAuthorizedAndroidFolder,
  readSafFile,
  resolveSafChild,
  revokeSafGrant,
  saveSafGrant,
  writeSafFile,
} from '@/platform/local-files/saf';


type Entry = {
  kind: 'file' | 'folder';
  content: string;
  modifiedAt: number;
};

const mocks = vi.hoisted(() => {
  const root = 'file:///documents';
  const tree = 'content://com.android.externalstorage.documents/tree/primary%3AOrbit';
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

    for (let index = 5; index < segments.length; index += 1) {
      const folder = segments.slice(0, index).join('/');
      if (!entries.has(folder)) entries.set(folder, { kind: 'folder', content: '', modifiedAt: 1_000 });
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

  return {
    root,
    tree,
    entries,
    normalize,
    join,
    parent,
    info,
    setFile,
    setFolder,
    list,
  };
});

vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-1' }));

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
      return 'text/plain';
    }

    get modificationTime(): number | null {
      return mocks.entries.get(this.uri)?.modifiedAt ?? null;
    }

    get exists(): boolean {
      return mocks.entries.get(this.uri)?.kind === 'file';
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
    }

    delete(): void {
      mocks.entries.delete(this.uri);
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
      return {
        exists: Boolean(entry),
        isDirectory: entry?.kind === 'folder',
        modificationTime: entry?.modifiedAt ?? null,
      };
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

      mocks.setFolder(this.uri);
    }

    static async pickDirectoryAsync(): Promise<FakeDirectory> {
      return new FakeDirectory(mocks.tree);
    }
  }

  return {
    Paths: {
      document: { uri: mocks.root },
      cache: { uri: 'file:///cache' },
      join: (...parts: string[]) => mocks.join(...parts),
      info: (uri: string) => mocks.info(uri),
    },
    File: FakeFile,
    Directory: FakeDirectory,
  };
});

let db: TestDatabase;
let grantId: string;

beforeEach(async () => {
  db = createTestDatabase();
  mocks.entries.clear();
  mocks.setFolder(mocks.tree);
  mocks.setFile(`${mocks.tree}/notes.md`, 'hello saf');
  mocks.setFolder(`${mocks.tree}/archive`);

  const grant = await pickAuthorizedAndroidFolder();
  grantId = grant.id;
  await saveSafGrant(db, grant);
});

afterEach(() => {
  db.close();
});

describe('Android SAF grants', () => {
  it('persists, lists, and revokes grants', async () => {
    const grants = await listSafGrants(db);
    expect(grants).toHaveLength(1);
    expect(grants[0].treeUri).toBe(mocks.tree);
    expect(grants[0].persisted).toBe(true);

    await revokeSafGrant(db, grantId);
    expect(await listSafGrants(db)).toEqual([]);
    await expect(getSafGrant(db, grantId)).rejects.toMatchObject({ kind: 'not_approved' });
  });

  it('rejects path escapes and absolute SAF paths', () => {
    expect(resolveSafChild(mocks.tree, 'archive/notes.md')).toBe(`${mocks.tree}/archive/notes.md`);
    expect(() => resolveSafChild(mocks.tree, '../secret')).toThrow();
    expect(() => resolveSafChild(mocks.tree, 'archive/../../secret')).toThrow();
    expect(() => resolveSafChild(mocks.tree, '/etc/passwd')).toThrow();
    expect(() => resolveSafChild(mocks.tree, 'C:\\Windows')).toThrow();
  });

  it('lists only children of the requested SAF folder', async () => {
    const root = await listSafDirectory(db, { grantId });
    expect(root.entries.map((entry) => entry.name).sort()).toEqual(['archive', 'notes.md']);
    expect(root.entries.every((entry) => entry.root === 'saf')).toBe(true);

    const nested = await listSafDirectory(db, { grantId, relative: 'archive' });
    expect(nested.entries).toEqual([]);
  });

  it('reads SAF files and truncates large content', async () => {
    const read = await readSafFile(db, { grantId, relative: 'notes.md' });
    expect(read.content).toBe('hello saf');
    expect(read.truncated).toBe(false);
    expect(read.ref.root).toBe('saf');

    mocks.setFile(`${mocks.tree}/big.txt`, 'x'.repeat(20_005));
    const big = await readSafFile(db, { grantId, relative: 'big.txt' });
    expect(big.truncated).toBe(true);
    expect(big.content).toHaveLength(20_000);
  });

  it('writes SAF files with conflict and overwrite rules', async () => {
    const created = await writeSafFile(db, {
      grantId,
      relative: 'new.md',
      content: 'new content',
    });

    expect(created.ref.uri).toBe(`${mocks.tree}/new.md`);
    expect(created.evidence.root).toBe('saf');
    expect((await readSafFile(db, { grantId, relative: 'new.md' })).content).toBe('new content');

    await expect(
      writeSafFile(db, { grantId, relative: 'new.md', content: 'other' })
    ).rejects.toMatchObject({ kind: 'conflict' });

    await writeSafFile(db, { grantId, relative: 'new.md', content: 'other', overwrite: true });
    expect((await readSafFile(db, { grantId, relative: 'new.md' })).content).toBe('other');
  });

  it('creates SAF folders and refuses duplicates', async () => {
    const folder = await createSafFolder(db, { grantId, relative: 'reports/2026' });
    expect(folder.ref.kind).toBe('folder');
    expect(folder.ref.root).toBe('saf');
    expect(folder.evidence.operation).toBe('mkdir');

    await expect(createSafFolder(db, { grantId, relative: 'reports/2026' })).rejects.toMatchObject({
      kind: 'conflict',
    });
  });

  it('refuses SAF access when the grant is missing', async () => {
    await revokeSafGrant(db, grantId);

    await expect(listSafDirectory(db, { grantId })).rejects.toMatchObject({ kind: 'not_approved' });
    await expect(readSafFile(db, { grantId, relative: 'notes.md' })).rejects.toMatchObject({
      kind: 'not_approved',
    });
    await expect(
      writeSafFile(db, { grantId, relative: 'x.md', content: 'x' })
    ).rejects.toMatchObject({ kind: 'not_approved' });
  });
});
