import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  getRandomBytes,
} from 'expo-crypto';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

import { BackupError } from '@/platform/backup/backup-errors';
import {
  BACKUP_AAD,
  BACKUP_CIPHER,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_IV_BYTES,
  BACKUP_KDF,
  BACKUP_PBKDF2_ITERATIONS,
  BACKUP_SALT_BYTES,
  base64ToBytes,
  bytesToBase64,
  decodeUtf8,
  encodeUtf8,
  parseEncryptedBackup,
  type EncryptedBackup,
} from '@/platform/backup/backup-format';

export const BACKUP_PASSWORD_MIN_LENGTH = 8;
export const BACKUP_PASSWORD_MAX_LENGTH = 256;

export function validateBackupPassword(password: string): string | null {
  if (password.length < BACKUP_PASSWORD_MIN_LENGTH) {
    return `Backup password must be at least ${BACKUP_PASSWORD_MIN_LENGTH} characters.`;
  }

  if (password.length > BACKUP_PASSWORD_MAX_LENGTH) {
    return `Backup password must be at most ${BACKUP_PASSWORD_MAX_LENGTH} characters.`;
  }

  return null;
}

export async function deriveBackupKey(
  password: string,
  salt: Uint8Array,
  iterations = BACKUP_PBKDF2_ITERATIONS
): Promise<Uint8Array> {
  const derived = await pbkdf2Async(sha256, encodeUtf8(password), salt, {
    c: iterations,
    dkLen: 32,
  });
  return Uint8Array.from(derived);
}

/** Encrypts a UTF-8 payload string into the self-describing backup envelope. */
export async function encryptBackupPayload(
  plaintext: string,
  password: string,
  now = Date.now()
): Promise<EncryptedBackup> {
  const passwordError = validateBackupPassword(password);

  if (passwordError) {
    throw new BackupError('invalid-format', passwordError);
  }

  const salt = getRandomBytes(BACKUP_SALT_BYTES);
  const keyBytes = await deriveBackupKey(password, salt);
  const key = await AESEncryptionKey.import(keyBytes);
  const sealed = await aesEncryptAsync(encodeUtf8(plaintext), key, {
    nonce: { length: BACKUP_IV_BYTES },
    additionalData: encodeUtf8(BACKUP_AAD),
  });
  const [iv, ciphertext, tag] = await Promise.all([
    sealed.iv('base64'),
    sealed.ciphertext({ includeTag: false, encoding: 'base64' }),
    sealed.tag('base64'),
  ]);

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: now,
    kdf: {
      algorithm: BACKUP_KDF,
      iterations: BACKUP_PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
    },
    cipher: {
      algorithm: BACKUP_CIPHER,
      iv,
      tag,
      ciphertext,
    },
  };
}

/** Decrypts a validated backup file, distinguishing wrong passwords clearly. */
export async function decryptBackupFile(
  text: string,
  password: string
): Promise<string> {
  const envelope = parseEncryptedBackup(text);

  if (password.length === 0) {
    throw new BackupError('wrong-password', 'Enter the backup password.');
  }

  try {
    const keyBytes = await deriveBackupKey(
      password,
      base64ToBytes(envelope.kdf.salt),
      envelope.kdf.iterations
    );
    const key = await AESEncryptionKey.import(keyBytes);
    const sealed = AESSealedData.fromParts(
      envelope.cipher.iv,
      envelope.cipher.ciphertext,
      envelope.cipher.tag
    );
    const plaintext = await aesDecryptAsync(sealed, key, {
      output: 'bytes',
      additionalData: encodeUtf8(BACKUP_AAD),
    });

    if (typeof plaintext === 'string') {
      return plaintext;
    }

    return decodeUtf8(plaintext);
  } catch (error) {
    if (error instanceof BackupError) {
      throw error;
    }

    throw new BackupError(
      'wrong-password',
      'The password is incorrect or the backup file is corrupted.'
    );
  }
}
