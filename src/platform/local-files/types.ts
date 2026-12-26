/** Local-only file system. Separate from Google Drive; no silent fallback. */

export type LocalRootKind = 'orbit_document' | 'orbit_safety' | 'orbit_cache' | 'saf';

export type LocalFileKind = 'file' | 'folder';

export type LocalFileReference = {
  id: string;
  root: LocalRootKind;
  uri: string;
  name: string;
  kind: LocalFileKind;
  mimeType: string;
  size: number | null;
  modifiedAt: number | null;
  sha256: string | null;
  readonly: boolean;
};

export type LocalOperationEvidence = {
  operation:
    | 'search'
    | 'read'
    | 'create'
    | 'edit'
    | 'save'
    | 'rename'
    | 'move'
    | 'organize'
    | 'mkdir'
    | 'report'
    | 'trash'
    | 'saf_pick'
    | 'saf_revoke';
  root: LocalRootKind;
  /** Never a Google Drive reference. */
  uri: string | null;
  path: string | null;
  exists: boolean | null;
  kind: LocalFileKind | null;
  size: number | null;
  sha256: string | null;
  movedFrom: string | null;
  movedTo: string | null;
  version: number | null;
  details: Record<string, unknown>;
};

export type LocalOperationResult<T = unknown> = {
  ok: boolean;
  data?: T;
  evidence?: LocalOperationEvidence;
  error?: string;
  errorKind?: LocalFileErrorKind;
};

export type LocalFileErrorKind =
  | 'not_found'
  | 'not_approved'
  | 'path_escape'
  | 'permission'
  | 'conflict'
  | 'io'
  | 'unsupported'
  | 'cancelled'
  | 'too_large'
  | 'not_configured';

export class LocalFileError extends Error {
  constructor(
    public readonly kind: LocalFileErrorKind,
    message: string
  ) {
    super(message);
    this.name = 'LocalFileError';
  }
}

/** Android SAF grant; tree URI persisted, no secrets. */
export type LocalSafGrant = {
  id: string;
  userId: number;
  treeUri: string;
  displayName: string | null;
  persisted: boolean;
  grantedAt: number;
  lastUsedAt: number | null;
};
