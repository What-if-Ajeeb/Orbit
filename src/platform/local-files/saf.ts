import { Directory, File, Paths } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { runInTransaction } from '@/platform/database/db-transaction';
import {
  describeLocalEntry,
  evidence,
  LOCAL_FILE_MAX_BYTES,
  LOCAL_READ_MAX_CHARS,
  sha256LocalFile,
  utf8ByteLength,
} from '@/platform/local-files/service';
import { LocalFileError, type LocalFileReference, type LocalOperationEvidence, type LocalSafGrant } from '@/platform/local-files/types';

const TABLE = `
CREATE TABLE IF NOT EXISTS local_saf_grants (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL DEFAULT 0,
  tree_uri TEXT NOT NULL,
  display_name TEXT,
  persisted INTEGER NOT NULL DEFAULT 1,
  granted_at INTEGER NOT NULL,
  last_used_at INTEGER
);
`;

async function ensureSchema(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(TABLE);
  const columns = await db.getAllAsync<{ name: string }>(
    `PRAGMA table_info(local_saf_grants)`
  );

  if (!columns.some((column) => column.name === 'user_id')) {
    try {
      await db.execAsync(
        `ALTER TABLE local_saf_grants ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (!/duplicate column/i.test(message)) {
        throw error;
      }
    }
  }
}

/** Android SAF: user picks a folder; persisted content:// tree. No silent escape. */
export async function pickAuthorizedAndroidFolder(
  userId: number,
  initialUri?: string
): Promise<LocalSafGrant> {
  let directory: Directory;

  try {
    directory = await Directory.pickDirectoryAsync(initialUri);
  } catch (error) {
    throw new LocalFileError(
      'not_approved',
      error instanceof Error ? error.message : 'Folder selection cancelled.'
    );
  }

  const treeUri = directory.uri;

  if (!treeUri.startsWith('content://')) {
    // Non-SAF returns are not treated as user-authorized SAF.
    throw new LocalFileError('unsupported', 'Android SAF did not return a content:// tree.');
  }

  const grant: LocalSafGrant = {
    id: `saf_${Crypto.randomUUID()}`,
    userId,
    treeUri,
    displayName: directory.name ?? null,
    persisted: true,
    grantedAt: Date.now(),
    lastUsedAt: null,
  };

  return grant;
}

export async function saveSafGrant(db: SQLiteDatabase, grant: LocalSafGrant): Promise<void> {
  await ensureSchema(db);
  await runInTransaction(db, async () => {
    await db.runAsync(
      `INSERT INTO local_saf_grants (id, user_id, tree_uri, display_name, persisted, granted_at, last_used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      grant.id,
      grant.userId,
      grant.treeUri,
      grant.displayName,
      grant.persisted ? 1 : 0,
      grant.grantedAt,
      grant.lastUsedAt
    );
  });
}

export async function listSafGrants(
  db: SQLiteDatabase,
  userId: number
): Promise<LocalSafGrant[]> {
  await ensureSchema(db);
  const rows = await db.getAllAsync<SafGrantRow>(
    `SELECT * FROM local_saf_grants WHERE user_id = ? ORDER BY granted_at DESC`,
    userId
  );

  return rows.map(toGrant);
}

export async function revokeSafGrant(
  db: SQLiteDatabase,
  id: string,
  userId: number
): Promise<void> {
  await ensureSchema(db);
  await runInTransaction(db, async () => {
    await db.runAsync(
      `DELETE FROM local_saf_grants WHERE id = ? AND user_id = ?`,
      id,
      userId
    );
  });
}

type SafGrantRow = {
  id: string;
  user_id: number;
  tree_uri: string;
  display_name: string | null;
  persisted: number;
  granted_at: number;
  last_used_at: number | null;
};

function toGrant(row: SafGrantRow): LocalSafGrant {
  return {
    id: row.id,
    userId: row.user_id,
    treeUri: row.tree_uri,
    displayName: row.display_name,
    persisted: row.persisted === 1,
    grantedAt: row.granted_at,
    lastUsedAt: row.last_used_at,
  };
}

/** Resolve a child under a persisted SAF tree; never escape the tree. */
export function resolveSafChild(treeUri: string, relative: string): string {
  const cleaned = relative.trim().replace(/\u0000/g, '').replace(/\\/g, '/');

  if (cleaned.startsWith('/') || cleaned.startsWith('~') || /^[a-zA-Z]:/.test(cleaned)) {
    throw new LocalFileError('path_escape', 'Only relative SAF paths are allowed.');
  }

  const segments = cleaned.split('/');

  if (segments.some((segment) => segment === '..')) {
    throw new LocalFileError('path_escape', 'SAF path escape is not allowed.');
  }

  const rel = segments.filter((segment) => segment && segment !== '.').join('/');
  const base = treeUri.replace(/\/+$/, '');

  return rel ? `${base}/${rel}` : base;
}

/** Load one persisted SAF grant by id. Missing/revoked grants are not approved. */
export async function getSafGrant(
  db: SQLiteDatabase,
  id: string,
  userId: number
): Promise<LocalSafGrant> {
  await ensureSchema(db);
  const row = await db.getFirstAsync<SafGrantRow>(
    `SELECT * FROM local_saf_grants WHERE id = ? AND user_id = ?`,
    id,
    userId
  );

  if (!row) throw new LocalFileError('not_approved', 'SAF grant not found or revoked.');

  return toGrant(row);
}

async function touchSafGrant(
  db: SQLiteDatabase,
  id: string,
  userId: number
): Promise<void> {
  try {
    await db.runAsync(
      `UPDATE local_saf_grants SET last_used_at = ? WHERE id = ? AND user_id = ?`,
      Date.now(),
      id,
      userId
    );
  } catch (error) {
    console.warn('Could not update SAF grant last_used_at.', error);
  }
}

export async function listSafDirectory(
  db: SQLiteDatabase,
  input: { userId: number; grantId: string; relative?: string }
): Promise<{ grant: LocalSafGrant; entries: LocalFileReference[] }> {
  const grant = await getSafGrant(db, input.grantId, input.userId);
  const uri = resolveSafChild(grant.treeUri, input.relative ?? '');

  let entries: (File | Directory)[];
  try {
    entries = new Directory(uri).list();
  } catch (error) {
    throw new LocalFileError('io', error instanceof Error ? error.message : 'Could not list SAF folder.');
  }

  await touchSafGrant(db, grant.id, grant.userId);

  return {
    grant,
    entries: entries.map((entry) =>
      describeLocalEntry(entry.uri, entry instanceof Directory ? 'folder' : 'file', 'saf')
    ),
  };
}

export async function readSafFile(
  db: SQLiteDatabase,
  input: { userId: number; grantId: string; relative: string }
): Promise<{ ref: LocalFileReference; content: string; truncated: boolean }> {
  const grant = await getSafGrant(db, input.grantId, input.userId);
  const uri = resolveSafChild(grant.treeUri, input.relative);
  const file = new File(uri);

  if (!file.exists) throw new LocalFileError('not_found', `Not found: ${uri}`);

  const content = await file.text();
  const truncated = content.length > LOCAL_READ_MAX_CHARS;
  const ref = describeLocalEntry(uri, 'file', 'saf');
  ref.sha256 = await sha256LocalFile(file);

  await touchSafGrant(db, grant.id, grant.userId);

  return { ref, content: truncated ? content.slice(0, LOCAL_READ_MAX_CHARS) : content, truncated };
}

export async function writeSafFile(
  db: SQLiteDatabase,
  input: {
    userId: number;
    grantId: string;
    relative: string;
    content: string;
    overwrite?: boolean;
  }
): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const grant = await getSafGrant(db, input.grantId, input.userId);

  if (!input.relative.trim()) {
    throw new LocalFileError('conflict', 'A relative SAF file path is required.');
  }

  if (utf8ByteLength(input.content) > LOCAL_FILE_MAX_BYTES) {
    throw new LocalFileError('too_large', 'File is too large.');
  }

  const uri = resolveSafChild(grant.treeUri, input.relative);
  const file = new File(uri);

  if (file.exists && !input.overwrite) {
    throw new LocalFileError('conflict', `File already exists: ${uri}`);
  }

  try {
    if (file.exists) file.delete();
    file.create();
    file.writeSync(input.content);
  } catch (error) {
    if (error instanceof LocalFileError) throw error;
    throw new LocalFileError('io', error instanceof Error ? error.message : 'Could not write SAF file.');
  }

  const ref = describeLocalEntry(uri, 'file', 'saf');
  ref.sha256 = await sha256LocalFile(file);
  await touchSafGrant(db, grant.id, grant.userId);

  return {
    ref,
    evidence: evidence('save', 'saf', uri, input.relative, ref, null, null, {
      bytes: utf8ByteLength(input.content),
      grantId: grant.id,
    }),
  };
}

export async function createSafFolder(
  db: SQLiteDatabase,
  input: { userId: number; grantId: string; relative: string }
): Promise<{ ref: LocalFileReference; evidence: LocalOperationEvidence }> {
  const grant = await getSafGrant(db, input.grantId, input.userId);

  if (!input.relative.trim()) {
    throw new LocalFileError('conflict', 'A relative SAF folder path is required.');
  }

  const uri = resolveSafChild(grant.treeUri, input.relative);
  const directory = new Directory(uri);

  if (directory.exists) throw new LocalFileError('conflict', `Folder already exists: ${uri}`);

  try {
    directory.create({ intermediates: true, idempotent: false });
  } catch (error) {
    if (error instanceof LocalFileError) throw error;
    throw new LocalFileError('io', error instanceof Error ? error.message : 'Could not create SAF folder.');
  }

  const ref = describeLocalEntry(uri, 'folder', 'saf');
  await touchSafGrant(db, grant.id, grant.userId);

  return {
    ref,
    evidence: evidence('mkdir', 'saf', uri, input.relative, ref, null, null, { grantId: grant.id }),
  };
}

export { Paths };
