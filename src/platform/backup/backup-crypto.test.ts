import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { BackupError } from '@/platform/backup/backup-errors';
import {
  decryptBackupFile,
  encryptBackupPayload,
  validateBackupPassword,
} from '@/platform/backup/backup-crypto';
import {
  bytesToBase64,
  serializeEncryptedBackup,
} from '@/platform/backup/backup-format';


class FakeSealed {
  constructor(
    readonly ivBytes: Uint8Array,
    readonly cipherBytes: Uint8Array,
    readonly tagBytes: Uint8Array
  ) {}

  async iv(encoding?: 'bytes' | 'base64') {
    return encoding === 'base64'
      ? Buffer.from(this.ivBytes).toString('base64')
      : this.ivBytes;
  }

  async ciphertext(options?: { includeTag?: boolean; encoding?: 'bytes' | 'base64' }) {
    const bytes = options?.includeTag
      ? Buffer.concat([Buffer.from(this.cipherBytes), Buffer.from(this.tagBytes)])
      : Buffer.from(this.cipherBytes);
    return options?.encoding === 'base64' ? bytes.toString('base64') : Uint8Array.from(bytes);
  }

  async tag(encoding?: 'bytes' | 'base64') {
    return encoding === 'base64'
      ? Buffer.from(this.tagBytes).toString('base64')
      : this.tagBytes;
  }
}

vi.mock('expo-crypto', async () => {
  class FakeKey {
    constructor(readonly bytes: Uint8Array) {}
  }

  return {
    AESEncryptionKey: {
      import: async (bytes: Uint8Array) => new FakeKey(bytes),
    },
    AESSealedData: {
      fromParts: (iv: string, ciphertext: string, tag: string) =>
        new FakeSealed(
          Uint8Array.from(Buffer.from(iv, 'base64')),
          Uint8Array.from(Buffer.from(ciphertext, 'base64')),
          Uint8Array.from(Buffer.from(tag, 'base64'))
        ),
    },
    aesEncryptAsync: async (
      plaintext: Uint8Array,
      key: FakeKey,
      options: { nonce: { length: number }; additionalData: Uint8Array }
    ) => {
      const iv = randomBytes(options.nonce.length);
      const cipher = createCipheriv('aes-256-gcm', key.bytes, iv);
      cipher.setAAD(Buffer.from(options.additionalData));
      const ciphertext = Buffer.concat([cipher.update(Buffer.from(plaintext)), cipher.final()]);
      return new FakeSealed(
        Uint8Array.from(iv),
        Uint8Array.from(ciphertext),
        Uint8Array.from(cipher.getAuthTag())
      );
    },
    aesDecryptAsync: async (
      sealed: FakeSealed,
      key: FakeKey,
      options: { additionalData: Uint8Array }
    ) => {
      const decipher = createDecipheriv('aes-256-gcm', key.bytes, sealed.ivBytes);
      decipher.setAAD(Buffer.from(options.additionalData));
      decipher.setAuthTag(sealed.tagBytes);
      return Uint8Array.from(
        Buffer.concat([decipher.update(sealed.cipherBytes), decipher.final()])
      );
    },
    getRandomBytes: (length: number) => Uint8Array.from(randomBytes(length)),
  };
});

describe('encrypted backup crypto', () => {
  it('encrypts and decrypts a UTF-8 payload with AES-256-GCM + PBKDF2', async () => {
    const secret = JSON.stringify({ message: 'नमस्ते 🔐', nested: [1, 2, 3] });
    const envelope = await encryptBackupPayload(secret, 'correct horse battery', 999);
    const file = serializeEncryptedBackup(envelope);

    expect(file).not.toContain('नमस्ते');
    expect(file).not.toContain('nested');
    expect(await decryptBackupFile(file, 'correct horse battery')).toBe(secret);
  });

  it('rejects the wrong password and tampered ciphertext', async () => {
    const file = serializeEncryptedBackup(
      await encryptBackupPayload('private data', 'correct horse battery')
    );

    await expect(decryptBackupFile(file, 'wrong password')).rejects.toMatchObject({
      code: 'wrong-password',
    });

    const parsed = JSON.parse(file) as { cipher: { ciphertext: string } };
    const altered = new Uint8Array(Buffer.from(parsed.cipher.ciphertext, 'base64'));
    altered[0] = altered[0]! ^ 0xff;
    parsed.cipher.ciphertext = bytesToBase64(altered);

    await expect(
      decryptBackupFile(JSON.stringify(parsed), 'correct horse battery')
    ).rejects.toMatchObject({ code: 'wrong-password' });
  });

  it('validates password length before deriving a key', async () => {
    expect(validateBackupPassword('short')).toMatch(/at least 8/);
    expect(validateBackupPassword('x'.repeat(257))).toMatch(/at most 256/);
    expect(validateBackupPassword('long enough')).toBeNull();
    await expect(encryptBackupPayload('x', 'short')).rejects.toBeInstanceOf(BackupError);
  });
});
