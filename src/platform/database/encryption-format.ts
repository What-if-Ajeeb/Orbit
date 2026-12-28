const SQLITE_HEADER = [
  0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66,
  0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00,
] as const;

export const DATABASE_KEY_BYTES = 32;
export const DATABASE_KEY_HEX_LENGTH = DATABASE_KEY_BYTES * 2;

/** True for the unencrypted SQLite file header ("SQLite format 3\0"). */
export function isPlaintextSqliteHeader(header: Uint8Array): boolean {
  if (header.length < SQLITE_HEADER.length) {
    return false;
  }

  for (let index = 0; index < SQLITE_HEADER.length; index += 1) {
    if (header[index] !== SQLITE_HEADER[index]) {
      return false;
    }
  }

  return true;
}

/** Database keys are 256-bit random values stored as 64 lowercase hex chars. */
export function isValidDatabaseKey(key: string): boolean {
  return new RegExp(`^[0-9a-f]{${DATABASE_KEY_HEX_LENGTH}}$`).test(key);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function sqlStringLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** SQLCipher accepts a raw key as "x'<64 hex>'" to skip passphrase KDF cost. */
export function buildKeyPragma(key: string): string {
  if (!isValidDatabaseKey(key)) {
    throw new Error('Invalid local database encryption key.');
  }

  return `PRAGMA key = "x'${key}'";`;
}

export function buildAttachEncryptedSql(
  databasePath: string,
  alias: string,
  key: string
): string {
  if (!isValidDatabaseKey(key)) {
    throw new Error('Invalid local database encryption key.');
  }

  if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) {
    throw new Error('Invalid attached database alias.');
  }

  return `ATTACH DATABASE ${sqlStringLiteral(databasePath)} AS ${alias} KEY "x'${key}'";`;
}

/** Converts an absolute filesystem path into a file:// URI for expo-file-system. */
export function toFileUri(path: string): string {
  if (path.startsWith('file://')) {
    return path;
  }

  return `file://${path.startsWith('/') ? '' : '/'}${path}`;
}

export function replaceFileName(path: string, fileName: string): string {
  const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return separator >= 0 ? `${path.slice(0, separator + 1)}${fileName}` : fileName;
}
