import { describe, expect, it, vi } from 'vitest';

import { base64ToBytes, bytesToBase64, hashEncode } from './hashEncode';

vi.mock('expo-crypto', () => ({
  randomUUID: () => '00000000-0000-4000-8000-000000000000',
}));

describe('hashEncode', () => {
  it('hashes with a standard vector', async () => {
    await expect(hashEncode({ action: 'hash', value: 'abc' })).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
    await expect(
      hashEncode({ action: 'hash', value: 'abc', algorithm: 'sha512' })
    ).resolves.toHaveLength(128);
  });

  it('hmacs without echoing the key', async () => {
    const result = await hashEncode({ action: 'hmac', value: 'message', key: 'secret' });
    expect(result).toMatch(/^[a-f0-9]{64}$/);
    expect(result).not.toContain('secret');
  });

  it('round-trips base64', async () => {
    const encoded = await hashEncode({ action: 'base64_encode', value: 'héllo' });
    expect(bytesToBase64(base64ToBytes(encoded))).toBe(encoded);
    await expect(hashEncode({ action: 'base64_decode', value: encoded })).resolves.toBe('héllo');
    await expect(hashEncode({ action: 'base64_decode', value: 'not base64!' })).rejects.toThrow(
      /valid base64/
    );
  });

  it('generates a uuid through expo-crypto', async () => {
    await expect(hashEncode({ action: 'uuid' })).resolves.toBe(
      '00000000-0000-4000-8000-000000000000'
    );
  });
});
