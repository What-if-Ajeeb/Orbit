import { BackupError } from '@/platform/backup/backup-errors';

export const BACKUP_FORMAT = 'orbit-encrypted-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_KDF = 'pbkdf2-sha256';
export const BACKUP_CIPHER = 'aes-256-gcm';
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_IV_BYTES = 12;
export const BACKUP_TAG_BYTES = 16;
export const BACKUP_PBKDF2_ITERATIONS = 120_000;
export const BACKUP_MIN_ITERATIONS = 10_000;
export const BACKUP_MAX_ITERATIONS = 2_000_000;
export const BACKUP_AAD = 'orbit-backup-v1';

export type EncryptedBackup = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_FORMAT_VERSION;
  createdAt: number;
  kdf: {
    algorithm: typeof BACKUP_KDF;
    iterations: number;
    salt: string;
  };
  cipher: {
    algorithm: typeof BACKUP_CIPHER;
    iv: string;
    tag: string;
    ciphertext: string;
  };
};

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const BASE64_LOOKUP = new Map<string, number>(
  Array.from(BASE64_ALPHABET, (char, index) => [char, index])
);

export function bytesToBase64(bytes: Uint8Array): string {
  let output = '';

  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = bytes[index + 1] ?? 0;
    const c = bytes[index + 2] ?? 0;
    const triplet = (a << 16) | (b << 8) | c;

    output += BASE64_ALPHABET[(triplet >> 18) & 63];
    output += BASE64_ALPHABET[(triplet >> 12) & 63];
    output += index + 1 < bytes.length ? BASE64_ALPHABET[(triplet >> 6) & 63] : '=';
    output += index + 2 < bytes.length ? BASE64_ALPHABET[triplet & 63] : '=';
  }

  return output;
}

export function base64ToBytes(value: string): Uint8Array {
  const normalized = value.trim();

  if (normalized.length === 0) {
    return new Uint8Array();
  }

  if (
    normalized.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)
  ) {
    throw new BackupError('invalid-format', 'Backup file contains invalid encoded data.');
  }

  const padding = normalized.endsWith('==') ? 2 : normalized.endsWith('=') ? 1 : 0;
  const output = new Uint8Array((normalized.length / 4) * 3 - padding);
  let offset = 0;

  for (let index = 0; index < normalized.length; index += 4) {
    const chunk = normalized.slice(index, index + 4);
    const values = [0, 0, 0, 0];

    for (let position = 0; position < 4; position += 1) {
      const char = chunk[position]!;

      if (char === '=') {
        if (position < 2 || index + 4 < normalized.length) {
          throw new BackupError('invalid-format', 'Backup file contains invalid padding.');
        }
        values[position] = 0;
      } else {
        const decoded = BASE64_LOOKUP.get(char);

        if (decoded === undefined) {
          throw new BackupError('invalid-format', 'Backup file contains invalid encoded data.');
        }
        values[position] = decoded;
      }
    }

    const triplet =
      (values[0]! << 18) | (values[1]! << 12) | (values[2]! << 6) | values[3]!;

    if (offset < output.length) output[offset++] = (triplet >> 16) & 255;
    if (offset < output.length) output[offset++] = (triplet >> 8) & 255;
    if (offset < output.length) output[offset++] = triplet & 255;
  }

  return output;
}

/** Encodes a JS string as UTF-8 bytes without relying on platform globals. */
export function encodeUtf8(value: string): Uint8Array {
  const bytes: number[] = [];

  for (let index = 0; index < value.length; index += 1) {
    let codePoint = value.charCodeAt(index);

    if (codePoint >= 0xd800 && codePoint <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);

      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + (next - 0xdc00);
        index += 1;
      }
    }

    if (codePoint < 0x80) {
      bytes.push(codePoint);
    } else if (codePoint < 0x800) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    }
  }

  return Uint8Array.from(bytes);
}

/** Decodes UTF-8 bytes; malformed sequences throw instead of becoming garbage. */
export function decodeUtf8(bytes: Uint8Array): string {
  let output = '';
  let index = 0;

  while (index < bytes.length) {
    const first = bytes[index++]!;

    if (first < 0x80) {
      output += String.fromCharCode(first);
      continue;
    }

    let extra = 0;
    let codePoint = 0;

    if ((first & 0xe0) === 0xc0) {
      extra = 1;
      codePoint = first & 0x1f;
    } else if ((first & 0xf0) === 0xe0) {
      extra = 2;
      codePoint = first & 0x0f;
    } else if ((first & 0xf8) === 0xf0) {
      extra = 3;
      codePoint = first & 0x07;
    } else {
      throw new BackupError('invalid-format', 'Backup file contains invalid text encoding.');
    }

    if (index + extra > bytes.length) {
      throw new BackupError('invalid-format', 'Backup file contains truncated text.');
    }

    for (let offset = 0; offset < extra; offset += 1) {
      const continuation = bytes[index++]!;

      if ((continuation & 0xc0) !== 0x80) {
        throw new BackupError('invalid-format', 'Backup file contains invalid text encoding.');
      }

      codePoint = (codePoint << 6) | (continuation & 0x3f);
    }

    if (codePoint > 0x10ffff) {
      throw new BackupError('invalid-format', 'Backup file contains invalid text encoding.');
    }

    output += String.fromCodePoint(codePoint);
  }

  return output;
}

export function serializeEncryptedBackup(envelope: EncryptedBackup): string {
  return JSON.stringify(envelope);
}

/** Validates the envelope before any expensive key derivation runs. */
export function parseEncryptedBackup(text: string): EncryptedBackup {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BackupError('invalid-format', 'This file is not an Orbit backup.');
  }

  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    throw new BackupError('invalid-format', 'This file is not an Orbit backup.');
  }

  if (parsed.version !== BACKUP_FORMAT_VERSION) {
    throw new BackupError(
      'invalid-format',
      'This backup was created by an unsupported Orbit version.'
    );
  }

  const kdf = parsed.kdf;
  const cipher = parsed.cipher;

  if (
    !isRecord(kdf) ||
    kdf.algorithm !== BACKUP_KDF ||
    typeof kdf.iterations !== 'number' ||
    !Number.isInteger(kdf.iterations) ||
    kdf.iterations < BACKUP_MIN_ITERATIONS ||
    kdf.iterations > BACKUP_MAX_ITERATIONS ||
    typeof kdf.salt !== 'string'
  ) {
    throw new BackupError('invalid-format', 'Backup encryption settings are invalid.');
  }

  if (
    !isRecord(cipher) ||
    cipher.algorithm !== BACKUP_CIPHER ||
    typeof cipher.iv !== 'string' ||
    typeof cipher.tag !== 'string' ||
    typeof cipher.ciphertext !== 'string'
  ) {
    throw new BackupError('invalid-format', 'Backup encryption settings are invalid.');
  }

  const salt = base64ToBytes(kdf.salt);
  const iv = base64ToBytes(cipher.iv);
  const tag = base64ToBytes(cipher.tag);
  base64ToBytes(cipher.ciphertext);

  if (
    salt.length < BACKUP_SALT_BYTES ||
    iv.length !== BACKUP_IV_BYTES ||
    tag.length !== BACKUP_TAG_BYTES
  ) {
    throw new BackupError('invalid-format', 'Backup encryption settings are invalid.');
  }

  const createdAt =
    typeof parsed.createdAt === 'number' && Number.isFinite(parsed.createdAt)
      ? parsed.createdAt
      : Date.now();

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt,
    kdf: {
      algorithm: BACKUP_KDF,
      iterations: kdf.iterations,
      salt: kdf.salt,
    },
    cipher: {
      algorithm: BACKUP_CIPHER,
      iv: cipher.iv,
      tag: cipher.tag,
      ciphertext: cipher.ciphertext,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
