import { getRandomBytes } from 'expo-crypto';
import { File, FileMode } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import {
  defaultDatabaseDirectory,
  openDatabaseAsync,
  type SQLiteDatabase,
} from 'expo-sqlite';
import { Platform } from 'react-native';

import { DATABASE_NAME } from '@/platform/database/db';
import {
  buildAttachEncryptedSql,
  buildKeyPragma,
  bytesToHex,
  DATABASE_KEY_BYTES,
  isPlaintextSqliteHeader,
  isValidDatabaseKey,
  replaceFileName,
  toFileUri,
} from '@/platform/database/encryption-format';

const DATABASE_KEY_STORAGE_KEY = 'orbit.database.encryption.key.v1';
const TEMP_DATABASE_NAME = `${DATABASE_NAME}.encrypted.tmp`;
const PLAINTEXT_BACKUP_SUFFIX = '.plaintext.bak';

export type EncryptionBootstrapResult =
  | 'unsupported'
  | 'no-database'
  | 'already-encrypted'
  | 'migrated';

let cachedDatabaseKey: string | null = null;

function secureStoreOptions(): SecureStore.SecureStoreOptions {
  return {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  };
}

/**
 * Returns the device-bound database key, creating it on first launch.
 *
 * The key lives in the platform keystore (SecureStore), not in the database or
 * JS bundle. A malformed existing key fails closed instead of being overwritten,
 * because replacing it would make the encrypted database unreadable.
 */
export async function getOrCreateDatabaseKey(): Promise<string> {
  if (cachedDatabaseKey) {
    return cachedDatabaseKey;
  }

  const existing = await SecureStore.getItemAsync(DATABASE_KEY_STORAGE_KEY);

  if (existing !== null) {
    if (!isValidDatabaseKey(existing)) {
      throw new Error('Stored local database key is invalid.');
    }

    cachedDatabaseKey = existing;
    return existing;
  }

  const generated = bytesToHex(getRandomBytes(DATABASE_KEY_BYTES));
  await SecureStore.setItemAsync(
    DATABASE_KEY_STORAGE_KEY,
    generated,
    secureStoreOptions()
  );
  cachedDatabaseKey = generated;
  return generated;
}

async function isCipherAvailable(db: SQLiteDatabase): Promise<boolean> {
  try {
    const row = await db.getFirstAsync<Record<string, unknown>>('PRAGMA cipher_version');
    return Boolean(
      row && Object.values(row).some((value) => typeof value === 'string' && value.length > 0)
    );
  } catch {
    return false;
  }
}

/**
 * Applies the database key to a fresh connection. Must run before any query
 * reads or writes the schema, so it is the first SQL statement on the
 * connection in `initializeDatabase`.
 */
export async function unlockEncryptedDatabase(db: SQLiteDatabase): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  const key = await getOrCreateDatabaseKey();
  await db.execAsync(buildKeyPragma(key));
}

async function verifyEncryptedDatabase(db: SQLiteDatabase, key: string): Promise<void> {
  await db.execAsync(buildKeyPragma(key));
  const check = await db.getFirstAsync<Record<string, unknown>>('PRAGMA quick_check');
  const value = check ? Object.values(check)[0] : undefined;

  if (typeof value !== 'string' || value.toLowerCase() !== 'ok') {
    throw new Error('Encrypted database verification failed.');
  }
}

function deleteIfExists(file: File): void {
  try {
    if (file.exists) {
      file.delete();
    }
  } catch {
    // Best effort cleanup; the failing operation reports the useful error.
  }
}

async function moveFile(source: File, destinationPath: string): Promise<void> {
  await source.move(new File(toFileUri(destinationPath)));
}

/**
 * Converts an existing plaintext SQLite database to SQLCipher before the app
 * opens its main connection.
 *
 * Safety rules:
 * - Only plaintext files with the SQLite header are converted.
 * - Conversion writes a temp file, verifies it with the key and quick_check,
 *   then replaces the original.
 * - The plaintext file is kept as a backup until the replaced encrypted file
 *   opens and verifies successfully; on failure the backup is restored.
 */
export async function prepareDatabaseEncryption(): Promise<EncryptionBootstrapResult> {
  if (Platform.OS === 'web') {
    return 'unsupported';
  }

  const directory = defaultDatabaseDirectory;

  if (!directory) {
    return 'unsupported';
  }

  const databaseFile = new File(toFileUri(directory), DATABASE_NAME);

  if (!databaseFile.exists) {
    return 'no-database';
  }

  const handle = databaseFile.open(FileMode.ReadOnly);
  let header: Uint8Array;

  try {
    header = await handle.readBytes(16);
  } finally {
    handle.close();
  }

  if (!isPlaintextSqliteHeader(header)) {
    return 'already-encrypted';
  }

  const source = await openDatabaseAsync(DATABASE_NAME, { useNewConnection: true });
  let sourcePath = '';
  let key = '';

  try {
    if (!(await isCipherAvailable(source))) {
      // A development binary built before SQLCipher was enabled still opens the
      // plaintext database normally. It will convert after the next native build.
      return 'unsupported';
    }

    // Flush any pending WAL frames into the main file before copying it.
    try {
      await source.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // Non-WAL databases have nothing to checkpoint.
    }

    const databaseList = await source.getFirstAsync<{ file: string }>(
      "SELECT file FROM pragma_database_list WHERE name = 'main'"
    );
    sourcePath = databaseList?.file ?? '';

    if (!sourcePath) {
      throw new Error('Could not resolve the local database file path.');
    }

    key = await getOrCreateDatabaseKey();
    const tempPath = replaceFileName(sourcePath, TEMP_DATABASE_NAME);
    const tempFile = new File(toFileUri(tempPath));
    deleteIfExists(tempFile);

    await source.execAsync(buildAttachEncryptedSql(tempPath, 'encrypted', key));
    await source.getAllAsync("SELECT sqlcipher_export('encrypted')");
    await source.execAsync('DETACH DATABASE encrypted;');
  } finally {
    // The source connection must close before the original file is replaced.
    await source.closeAsync();
  }

  if (!sourcePath || !key) {
    throw new Error('Encrypted database migration did not initialise.');
  }

  const tempPath = replaceFileName(sourcePath, TEMP_DATABASE_NAME);
  const tempFile = new File(toFileUri(tempPath));

  // Verify the encrypted copy before touching the original.
  const tempDb = await openDatabaseAsync(
    TEMP_DATABASE_NAME,
    { useNewConnection: true },
    directory
  );
  try {
    await verifyEncryptedDatabase(tempDb, key);
  } finally {
    await tempDb.closeAsync();
  }

  const originalFile = new File(toFileUri(sourcePath));
  const backupPath = `${sourcePath}${PLAINTEXT_BACKUP_SUFFIX}`;
  const backupFile = new File(toFileUri(backupPath));
  deleteIfExists(backupFile);
  deleteIfExists(new File(toFileUri(`${sourcePath}-wal`)));
  deleteIfExists(new File(toFileUri(`${sourcePath}-shm`)));
  deleteIfExists(new File(toFileUri(`${tempPath}-wal`)));
  deleteIfExists(new File(toFileUri(`${tempPath}-shm`)));

  await moveFile(originalFile, backupPath);

  try {
    await moveFile(tempFile, sourcePath);

    const encryptedDb = await openDatabaseAsync(
      DATABASE_NAME,
      { useNewConnection: true },
      directory
    );
    try {
      await verifyEncryptedDatabase(encryptedDb, key);
    } finally {
      await encryptedDb.closeAsync();
    }

    deleteIfExists(backupFile);
  } catch (error) {
    try {
      const currentFile = new File(toFileUri(sourcePath));
      deleteIfExists(currentFile);
      await moveFile(backupFile, sourcePath);
    } catch {
      // Preserve the original error; recovery failure is reported by boot.
    }
    throw error;
  }

  return 'migrated';
}

/** Test hook: forget the in-memory key cache between cases. */
export function resetDatabaseKeyCacheForTests(): void {
  cachedDatabaseKey = null;
}
