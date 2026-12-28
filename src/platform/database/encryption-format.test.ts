import { describe, expect, it } from 'vitest';

import {
  buildAttachEncryptedSql,
  buildKeyPragma,
  bytesToHex,
  isPlaintextSqliteHeader,
  isValidDatabaseKey,
  replaceFileName,
  sqlStringLiteral,
  toFileUri,
} from '@/platform/database/encryption-format';

const KEY = 'a'.repeat(64);

function sqliteHeader(): Uint8Array {
  return new Uint8Array([
    0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66,
    0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00,
  ]);
}

describe('database encryption format helpers', () => {
  it('detects the plaintext SQLite header only', () => {
    expect(isPlaintextSqliteHeader(sqliteHeader())).toBe(true);
    expect(isPlaintextSqliteHeader(new Uint8Array(16))).toBe(false);
    expect(isPlaintextSqliteHeader(sqliteHeader().subarray(0, 8))).toBe(false);

    const encrypted = sqliteHeader();
    encrypted[0] = 0x12;
    expect(isPlaintextSqliteHeader(encrypted)).toBe(false);
  });

  it('accepts only 256-bit lowercase hex keys', () => {
    expect(isValidDatabaseKey(KEY)).toBe(true);
    expect(isValidDatabaseKey('A'.repeat(64))).toBe(false);
    expect(isValidDatabaseKey('a'.repeat(62))).toBe(false);
    expect(isValidDatabaseKey("'; DROP TABLE users; --")).toBe(false);
  });

  it('builds raw-key SQLCipher statements and rejects unsafe input', () => {
    expect(buildKeyPragma(KEY)).toBe(`PRAGMA key = "x'${KEY}'";`);
    expect(buildAttachEncryptedSql("/data/it's orbit.db.tmp", 'encrypted', KEY)).toBe(
      `ATTACH DATABASE '/data/it''s orbit.db.tmp' AS encrypted KEY "x'${KEY}'";`
    );
    expect(() => buildKeyPragma("' OR 1=1 --")).toThrow(/Invalid local database/);
    expect(() => buildAttachEncryptedSql('/tmp/x', 'bad alias', KEY)).toThrow(/alias/);
  });

  it('escapes SQL string literals and paths', () => {
    expect(sqlStringLiteral("a'b")).toBe("'a''b'");
    expect(bytesToHex(new Uint8Array([0, 15, 255]))).toBe('000fff');
    expect(replaceFileName('/data/user/0/db/orbit.db', 'orbit.db.tmp')).toBe(
      '/data/user/0/db/orbit.db.tmp'
    );
    expect(toFileUri('/data/orbit.db')).toBe('file:///data/orbit.db');
    expect(toFileUri('file:///data/orbit.db')).toBe('file:///data/orbit.db');
  });
});
