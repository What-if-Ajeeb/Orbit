import { Directory, File, Paths } from 'expo-file-system';

import {
  approvedLocalRoot,
  isInsideRoot,
  localDocumentRoot,
  localRootKind,
  resolveUnderRoot,
  safeFileName,
} from './paths';
import { LocalFileError, type LocalFileReference, type LocalOperationEvidence } from './types';

export const LOCAL_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const LOCAL_READ_MAX_CHARS = 20_000;
export const LOCAL_SEARCH_MAX_RESULTS = 200;

/** UTF-8 byte length without relying on TextEncoder (not always present in Hermes). */
export function utf8ByteLength(value: string): number {
  let bytes = 0;

  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }

  return bytes;
}

export function describeLocalEntry(
  uri: string,
  kind: 'file' | 'folder',
  root: LocalFileReference['root'] = 'orbit_document'
): LocalFileReference {
  if (kind === 'folder') {
    const dir = new Directory(uri);
    return {
      id: uri,
      root,
      uri,
      name: dir.name,
      kind,
      mimeType: 'inode/directory',
      size: dir.size ?? null,
      modifiedAt: dir.info().modificationTime ?? null,
      sha256: null,
      readonly: false,
    };
  }

  const file = new File(uri);
  return {
    id: uri,
    root,
    uri,
    name: file.name,
    kind,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    modifiedAt: file.modificationTime ?? null,
    sha256: null,
    readonly: false,
  };
}

export async function sha256LocalFile(file: File): Promise<string | null> {
  try {
    return await file.digest('SHA-256');
  } catch {
    return null;
  }
}

function ensureExists(uri: string, kind: 'file' | 'folder'): void {
  const info = Paths.info(uri);

  if (!info.exists) {
    throw new LocalFileError('not_found', `Not found: ${uri}`);
  }

  if (kind === 'file' && info.isDirectory) {
    throw new LocalFileError('conflict', `Not a file: ${uri}`);
  }

  if (kind === 'folder' && !info.isDirectory) {
    throw new LocalFileError('conflict', `Not a folder: ${uri}`);
  }
}

function atomicWrite(file: File, content: string): void {
  const tmp = new File(file.parentDirectory, `.${file.name}.orbit-tmp`);

  if (tmp.exists) tmp.delete();

  tmp.create();
  tmp.writeSync(content);

  if (file.exists) file.delete();
  tmp.moveSync(file);
}

export type LocalFileSearchResult = {
  matches: LocalFileReference[];
  truncated: boolean;
  /** Folders that could not be read; results are partial, not silently complete. */
  skippedFolders: number;
};

/** Local search under `root`. No external service; honest failure. */
export async function searchLocalFiles(input: {
  root?: string;
  query?: string;
  limit?: number;
  recursive?: boolean;
}): Promise<LocalFileSearchResult> {
  const root = approvedLocalRoot(input.root);
  const query = (input.query ?? '').trim().toLowerCase();
  const limit = Math.min(Math.max(input.limit ?? 50, 1), LOCAL_SEARCH_MAX_RESULTS);
  const matches: LocalFileReference[] = [];
  let skippedFolders = 0;

  function visit(dirUri: string, depth: number): void {
    if (matches.length >= limit) return;
    if (input.recursive === false && depth > 0) return;

    let entries: (File | Directory)[];
    try {
      entries = new Directory(dirUri).list();
    } catch {
      // Report partial results instead of pretending the tree was complete.
      skippedFolders += 1;
      return;
    }

    for (const entry of entries) {
      if (matches.length >= limit) break;

      const name = entry.name;
      const uri = entry.uri;

      if (!query || name.toLowerCase().includes(query)) {
        matches.push(describeLocalEntry(uri, entry instanceof Directory ? 'folder' : 'file'));
      }

      if (entry instanceof Directory && input.recursive !== false) {
        visit(uri, depth + 1);
      }
    }
  }

  try {
    ensureExists(root, 'folder');
    visit(root, 0);
  } catch (error) {
    if (error instanceof LocalFileError) throw error;
    throw new LocalFileError('io', error instanceof Error ? error.message : 'Search failed.');
  }

  return { matches, truncated: matches.length >= limit, skippedFolders };
}

export async function readLocalFile(uri: string, root?: string): Promise<{ ref: LocalFileReference; content: string; truncated: boolean }> {
  const approvedRoot = approvedLocalRoot(root);
  const resolved = resolveUnderRoot(approvedRoot, relativeFromRoot(uri, approvedRoot));
  ensureExists(resolved.uri, 'file');

  const file = new File(resolved.uri);
  const content = await file.text();
  const truncated = content.length > LOCAL_READ_MAX_CHARS;
  const ref = describeLocalEntry(resolved.uri, 'file');
  ref.sha256 = await sha256LocalFile(file);

  return { ref, content: truncated ? content.slice(0, LOCAL_READ_MAX_CHARS) : content, truncated };
}

function relativeFromRoot(uri: string, root: string): string {
  const cleanRoot = root.replace(/\/+$/, '');
  const cleanUri = uri.replace(/\/+$/, '');

  if (cleanUri === cleanRoot) return '';

  if (cleanUri.startsWith(`${cleanRoot}/`)) {
    return cleanUri.slice(cleanRoot.length + 1);
  }

  // A relative path passed directly.
  return uri;
}

export async function createLocalFile(input: {
  root?: string;
  path: string;
  content: string;
  overwrite?: boolean;
}): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const root = approvedLocalRoot(input.root);
  const resolved = resolveUnderRoot(root, input.path);

  if (!resolved.rel) {
    throw new LocalFileError('conflict', 'A relative file path is required.');
  }

  if (utf8ByteLength(input.content) > LOCAL_FILE_MAX_BYTES) {
    throw new LocalFileError('too_large', 'File is too large.');
  }

  ensureParent(resolved.uri);

  const file = new File(resolved.uri);

  if (file.exists && !input.overwrite) {
    throw new LocalFileError('conflict', `File already exists: ${resolved.uri}`);
  }

  atomicWrite(file, input.content);

  const ref = describeLocalEntry(resolved.uri, 'file');
  ref.sha256 = await sha256LocalFile(file);

  return {
    ref,
    evidence: evidence('create', localRootKind(root), resolved.uri, resolved.rel, ref, null, null, {
      bytes: utf8ByteLength(input.content),
    }),
  };
}

export async function createLocalFolder(input: {
  root?: string;
  path: string;
}): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const root = approvedLocalRoot(input.root);
  const resolved = resolveUnderRoot(root, input.path);

  if (!resolved.rel) {
    throw new LocalFileError('conflict', 'A relative folder path is required.');
  }

  const dir = new Directory(resolved.uri);

  if (dir.exists) {
    throw new LocalFileError('conflict', `Folder already exists: ${resolved.uri}`);
  }

  dir.create({ intermediates: true, idempotent: false });
  ensureExists(resolved.uri, 'folder');

  const ref = describeLocalEntry(resolved.uri, 'folder');
  return { ref, evidence: evidence('mkdir', localRootKind(root), resolved.uri, resolved.rel, ref, null, null, {}) };
}

export async function editLocalFile(input: {
  uri: string;
  old: string;
  new: string;
  root?: string;
  replaceAll?: boolean;
}): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const approvedRoot = approvedLocalRoot(input.root);
  const resolved = resolveUnderRoot(approvedRoot, relativeFromRoot(input.uri, approvedRoot));

  if (!resolved.rel) throw new LocalFileError('conflict', 'A relative file path is required.');

  ensureExists(resolved.uri, 'file');

  const file = new File(resolved.uri);
  const current = await file.text();

  if (!input.old) throw new LocalFileError('conflict', 'old string is required.');

  const count = current.split(input.old).length - 1;

  if (count === 0) throw new LocalFileError('conflict', 'old string not found.');

  const next = input.replaceAll
    ? current.split(input.old).join(input.new)
    : current.replace(input.old, input.new);

  atomicWrite(file, next);

  const ref = describeLocalEntry(resolved.uri, 'file');
  ref.sha256 = await sha256LocalFile(file);

  return { ref, evidence: evidence('edit', localRootKind(approvedRoot), resolved.uri, resolved.rel, ref, null, null, { replacements: input.replaceAll ? count : 1 }) };
}

export async function saveLocalFile(input: {
  uri: string;
  content: string;
  root?: string;
}): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const approvedRoot = approvedLocalRoot(input.root);
  const resolved = resolveUnderRoot(approvedRoot, relativeFromRoot(input.uri, approvedRoot));

  if (!resolved.rel) throw new LocalFileError('conflict', 'A relative file path is required.');

  if (utf8ByteLength(input.content) > LOCAL_FILE_MAX_BYTES) throw new LocalFileError('too_large', 'File is too large.');

  ensureParent(resolved.uri);
  const file = new File(resolved.uri);
  atomicWrite(file, input.content);

  const ref = describeLocalEntry(resolved.uri, 'file');
  ref.sha256 = await sha256LocalFile(file);

  return {
    ref,
    evidence: evidence('save', localRootKind(approvedRoot), resolved.uri, resolved.rel, ref, null, null, {
      bytes: utf8ByteLength(input.content),
    }),
  };
}

export async function renameLocal(input: {
  uri: string;
  newName: string;
  root?: string;
}): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const approvedRoot = approvedLocalRoot(input.root);
  const resolved = resolveUnderRoot(approvedRoot, relativeFromRoot(input.uri, approvedRoot));
  const info = Paths.info(resolved.uri);

  if (!info.exists) throw new LocalFileError('not_found', `Not found: ${resolved.uri}`);

  const newName = safeFileName(input.newName);
  const kind: 'file' | 'folder' = info.isDirectory ? 'folder' : 'file';
  const parentUri = parentOf(resolved.uri);
  const targetUri = Paths.join(parentUri, newName);

  if (!isInsideRoot(targetUri, approvedRoot)) {
    throw new LocalFileError('path_escape', 'Rename escapes the approved root.');
  }

  if (Paths.info(targetUri).exists) throw new LocalFileError('conflict', `Target exists: ${targetUri}`);

  if (kind === 'folder') new Directory(resolved.uri).rename(newName);
  else new File(resolved.uri).rename(newName);

  const ref = describeLocalEntry(targetUri, kind);
  return { ref, evidence: evidence('rename', localRootKind(approvedRoot), targetUri, null, ref, resolved.uri, targetUri, {}) };
}

export async function moveLocal(input: {
  uri: string;
  destination: string;
  root?: string;
}): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const approvedRoot = approvedLocalRoot(input.root);
  const src = resolveUnderRoot(approvedRoot, relativeFromRoot(input.uri, approvedRoot));
  const dst = resolveUnderRoot(approvedRoot, input.destination);

  if (!src.rel) {
    throw new LocalFileError('path_escape', 'The approved root cannot be moved.');
  }

  const srcInfo = Paths.info(src.uri);

  if (!srcInfo.exists) throw new LocalFileError('not_found', `Not found: ${src.uri}`);

  const kind: 'file' | 'folder' = srcInfo.isDirectory ? 'folder' : 'file';
  const srcName = baseNameOf(src.uri);
  let targetUri = dst.uri;

  const dstInfo = Paths.info(dst.uri);
  if (dstInfo.exists && dstInfo.isDirectory) {
    targetUri = Paths.join(dst.uri, srcName);
  }

  if (!isInsideRoot(targetUri, approvedRoot)) {
    throw new LocalFileError('path_escape', 'Move escapes the approved root.');
  }

  if (Paths.info(targetUri).exists) throw new LocalFileError('conflict', `Target exists: ${targetUri}`);

  ensureParent(targetUri);

  if (kind === 'folder') {
    new Directory(src.uri).move(new Directory(targetUri));
  } else {
    new File(src.uri).move(new File(targetUri));
  }

  const ref = describeLocalEntry(targetUri, kind);
  return { ref, evidence: evidence('move', localRootKind(approvedRoot), targetUri, null, ref, src.uri, targetUri, {}) };
}

/** Parent of a URI, removing exactly one path segment. */
export function parentOf(uri: string): string {
  const clean = uri.replace(/\/+$/, '');
  const index = clean.lastIndexOf('/');

  if (index <= 0) return clean;

  return clean.slice(0, index);
}

function baseNameOf(uri: string): string {
  return uri.replace(/\/+$/, '').split('/').pop() ?? uri;
}

export async function organizeLocal(input: {
  uri: string;
  destinationFolder: string;
  root?: string;
}): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const approvedRoot = approvedLocalRoot(input.root);
  const folder = resolveUnderRoot(approvedRoot, input.destinationFolder);

  try {
    await createLocalFolder({ root: approvedRoot, path: input.destinationFolder });
  } catch (error) {
    if (!(error instanceof LocalFileError) || error.kind !== 'conflict') {
      // If it already exists, continue; otherwise rethrow honestly.
      if (Paths.info(folder.uri).exists && Paths.info(folder.uri).isDirectory) {
        // ok
      } else {
        throw error;
      }
    }
  }

  return moveLocal({ uri: input.uri, destination: input.destinationFolder, root: approvedRoot });
}

export function evidence(
  operation: LocalOperationEvidence['operation'],
  root: LocalFileReference['root'],
  uri: string | null,
  path: string | null,
  ref: LocalFileReference | null,
  movedFrom: string | null,
  movedTo: string | null,
  details: Record<string, unknown>
): LocalOperationEvidence {
  return {
    operation,
    root,
    uri,
    path,
    exists: ref ? true : null,
    kind: ref?.kind ?? null,
    size: ref?.size ?? null,
    sha256: ref?.sha256 ?? null,
    movedFrom,
    movedTo,
    version: null,
    details,
  };
}

function ensureParent(uri: string): void {
  const parent = new Directory(uri, '..').uri;
  new Directory(parent).create({ intermediates: true, idempotent: true });
}

/** local document root default; no Google Drive fallback. */
export function defaultLocalRoot(): string {
  return localDocumentRoot();
}

export { Paths };
