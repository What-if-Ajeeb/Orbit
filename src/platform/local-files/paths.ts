import { Paths } from 'expo-file-system';

import { LocalFileError } from '@/platform/local-files/types';

export type ApprovedLocalRootName = 'orbit_document' | 'orbit_safety' | 'orbit_cache';

/** Reject anything that can escape an approved root. */
export function safeFileName(value: string): string {
  const name = value.trim();

  if (!name || name === '.' || name === '..') {
    throw new Error('A non-empty name is required.');
  }

  if (/[\\/]/.test(name)) {
    throw new Error('A name cannot contain path separators.');
  }

  if (name.includes('\u0000')) {
    throw new Error('A name cannot contain NUL.');
  }

  return name;
}

export function normalizeRelativePath(value: string): string {
  const text = value.trim().replace(/\u0000/g, '');

  if (!text) return '';

  // No absolute paths, no home, no UNC, no Windows drive, no `..`.
  if (text.startsWith('/') || text.startsWith('\\') || text.startsWith('~')) {
    throw new Error('Absolute paths are not allowed.');
  }

  if (/^[a-zA-Z]:/.test(text)) {
    throw new Error('Windows drive paths are not allowed.');
  }

  if (text.startsWith('file://') || text.startsWith('content://')) {
    throw new Error('Only relative paths inside an approved root are allowed.');
  }

  const segments = text
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.');

  if (segments.some((segment) => segment === '..')) {
    throw new Error('Path escape (`..`) is not allowed.');
  }

  return segments.join('/');
}

function stripSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

export function isInsideRoot(uri: string, root: string): boolean {
  const cleanUri = stripSlash(uri);
  const cleanRoot = stripSlash(root);

  if (cleanUri === cleanRoot) return true;

  // content:// trees are authorized separately; do not mix with file roots.
  if (cleanUri.startsWith('content://') || cleanRoot.startsWith('content://')) {
    return cleanUri === cleanRoot || cleanUri.startsWith(`${cleanRoot}/`);
  }

  return cleanUri.startsWith(`${cleanRoot}/`) && !cleanUri.includes('..');
}

export function resolveUnderRoot(root: string, relative: string): { rel: string; uri: string } {
  const rel = normalizeRelativePath(relative);
  const rootUri = stripSlash(root);
  const uri = rel ? Paths.join(rootUri, rel) : rootUri;

  if (!isInsideRoot(uri, rootUri)) {
    throw new Error('Resolved path escapes the approved root.');
  }

  return { rel, uri };
}

export function localDocumentRoot(): string {
  return stripSlash(Paths.document.uri);
}

export function localCacheRoot(): string {
  return stripSlash(Paths.cache.uri);
}

export function localSafetyRoot(): string {
  return Paths.join(localDocumentRoot(), 'orbit-safety');
}

/**
 * Resolve a caller-supplied root to an approved local root only.
 *
 * Tools may pass a root *name* (`orbit_document`, `orbit_safety`,
 * `orbit_cache`) or the exact canonical URI of one of those roots. Anything
 * else, including arbitrary `file://` or `content://` URIs, is rejected. SAF
 * trees are authorized separately through a persisted grant.
 */
export function localRootKind(uri: string): ApprovedLocalRootName {
  const clean = stripSlash(uri);

  if (clean === localDocumentRoot()) return 'orbit_document';
  if (clean === localSafetyRoot()) return 'orbit_safety';
  if (clean === localCacheRoot()) return 'orbit_cache';

  throw new LocalFileError('not_approved', 'Unknown local root.');
}

export function approvedLocalRoot(value?: string | null): string {
  const requested = (value ?? '').trim();

  if (!requested || requested === 'orbit_document') return localDocumentRoot();
  if (requested === 'orbit_safety') return localSafetyRoot();
  if (requested === 'orbit_cache') return localCacheRoot();

  const documentRoot = localDocumentRoot();
  const safetyRoot = localSafetyRoot();
  const cacheRoot = localCacheRoot();

  if (requested === documentRoot) return documentRoot;
  if (requested === safetyRoot) return safetyRoot;
  if (requested === cacheRoot) return cacheRoot;

  throw new LocalFileError(
    'not_approved',
    'Only approved local roots (orbit_document, orbit_safety, orbit_cache) are allowed.'
  );
}

export function isContentUri(value: string): boolean {
  return value.startsWith('content://');
}
