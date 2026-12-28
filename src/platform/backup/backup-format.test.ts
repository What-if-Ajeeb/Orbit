import { describe, expect, it } from 'vitest';

import { BackupError } from '@/platform/backup/backup-errors';
import {
  BACKUP_CIPHER,
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BACKUP_IV_BYTES,
  BACKUP_KDF,
  BACKUP_SALT_BYTES,
  BACKUP_TAG_BYTES,
  base64ToBytes,
  bytesToBase64,
  decodeUtf8,
  encodeUtf8,
  parseEncryptedBackup,
  serializeEncryptedBackup,
  type EncryptedBackup,
} from '@/platform/backup/backup-format';

function envelope(): EncryptedBackup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: 123,
    kdf: {
      algorithm: BACKUP_KDF,
      iterations: 120_000,
      salt: bytesToBase64(new Uint8Array(BACKUP_SALT_BYTES).fill(1)),
    },
    cipher: {
      algorithm: BACKUP_CIPHER,
      iv: bytesToBase64(new Uint8Array(BACKUP_IV_BYTES).fill(2)),
      tag: bytesToBase64(new Uint8Array(BACKUP_TAG_BYTES).fill(3)),
      ciphertext: bytesToBase64(new Uint8Array([4, 5, 6])),
    },
  };
}

describe('backup envelope format', () => {
  it('round-trips base64 bytes and UTF-8 text', () => {
    for (const bytes of [
      new Uint8Array(),
      new Uint8Array([0]),
      new Uint8Array([1, 2]),
      new Uint8Array([1, 2, 3]),
      Uint8Array.from({ length: 257 }, (_, index) => index % 256),
    ]) {
      expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
    }

    for (const text of ['', 'hello', 'नमस्ते Orbit 🚀', 'line\nbreak\0null']) {
      expect(decodeUtf8(encodeUtf8(text))).toBe(text);
    }
  });

  it('rejects malformed base64 instead of silently accepting it', () => {
    expect(() => base64ToBytes('abc')).toThrow(BackupError);
    expect(() => base64ToBytes('!!!!')).toThrow(BackupError);
    expect(() => base64ToBytes('ab=c')).toThrow(BackupError);
  });

  it('serializes and parses a valid encrypted backup envelope', () => {
    const value = envelope();
    const parsed = parseEncryptedBackup(serializeEncryptedBackup(value));
    expect(parsed).toEqual(value);
  });

  it('rejects wrong formats, versions and weakened KDF settings', () => {
    const cases: unknown[] = [
      null,
      'hello',
      {},
      { ...envelope(), format: 'other' },
      { ...envelope(), version: 2 },
      { ...envelope(), kdf: { ...envelope().kdf, iterations: 1 } },
      { ...envelope(), kdf: { ...envelope().kdf, iterations: 9_999_999 } },
      { ...envelope(), kdf: { ...envelope().kdf, salt: bytesToBase64(new Uint8Array(4)) } },
      { ...envelope(), cipher: { ...envelope().cipher, iv: bytesToBase64(new Uint8Array(4)) } },
      { ...envelope(), cipher: { ...envelope().cipher, tag: bytesToBase64(new Uint8Array(4)) } },
    ];

    for (const value of cases) {
      expect(() => parseEncryptedBackup(JSON.stringify(value))).toThrow(BackupError);
    }
    expect(() => parseEncryptedBackup('{not json')).toThrow(BackupError);
  });
});
