import { describe, expect, it } from 'vitest';

import {
  derivePasswordHash,
  hashPassword,
  PBKDF2_ITERATIONS,
  parsePasswordHash,
  PASSWORD_SCHEME,
  verifyPassword,
} from '@/platform/auth/password';

const SALT = '00112233445566778899aabbccddeeff';

describe('password hashing', () => {
  it('stores algorithm and iteration metadata in new hashes', async () => {
    const stored = await hashPassword('correct horse cherry', SALT);

    expect(stored).toMatch(new RegExp(`^${PASSWORD_SCHEME}\\$${PBKDF2_ITERATIONS}\\$[0-9a-f]{64}$`));
    expect(parsePasswordHash(stored)).toMatchObject({
      iterations: PBKDF2_ITERATIONS,
      legacy: false,
    });
  });

  it('verifies a new hash and rejects a wrong password', async () => {
    const stored = await hashPassword('correct horse cherry', SALT);

    expect(await verifyPassword('correct horse cherry', SALT, stored)).toEqual({
      valid: true,
      needsRehash: false,
    });
    expect(await verifyPassword('wrong password', SALT, stored)).toEqual({
      valid: false,
      needsRehash: false,
    });
  });

  it('verifies legacy bare hex hashes and flags them for rehash', async () => {
    const legacy = await derivePasswordHash('legacy password', SALT, 120_000);

    expect(parsePasswordHash(legacy)).toMatchObject({ legacy: true, iterations: 120_000 });
    expect(await verifyPassword('legacy password', SALT, legacy)).toEqual({
      valid: true,
      needsRehash: true,
    });
  });

  it('flags hashes using an older iteration count for rehash', async () => {
    const stored = await hashPassword('old count', SALT, 20_000);

    expect(await verifyPassword('old count', SALT, stored)).toEqual({
      valid: true,
      needsRehash: true,
    });
  });

  it('fails closed on unknown schemes, malformed hashes and unsafe iteration counts', async () => {
    for (const bad of [
      '',
      'not-a-hash',
      'sha1$120000$' + 'a'.repeat(64),
      `${PASSWORD_SCHEME}$1$${'a'.repeat(64)}`,
      `${PASSWORD_SCHEME}$99999999$${'a'.repeat(64)}`,
      `${PASSWORD_SCHEME}$120000$short`,
    ]) {
      expect(parsePasswordHash(bad)).toBeNull();
      expect(await verifyPassword('anything', SALT, bad)).toEqual({
        valid: false,
        needsRehash: false,
      });
    }
  });
});
