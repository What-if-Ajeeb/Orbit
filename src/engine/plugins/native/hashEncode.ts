import { hmac } from '@noble/hashes/hmac.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export type HashAlgorithm = 'sha256' | 'sha512';

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';

  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    const chunk = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += BASE64[(chunk >> 18) & 63];
    out += BASE64[(chunk >> 12) & 63];
    out += b === undefined ? '=' : BASE64[(chunk >> 6) & 63];
    out += c === undefined ? '=' : BASE64[chunk & 63];
  }

  return out;
}

export function base64ToBytes(value: string): Uint8Array {
  const clean = value.replace(/\s+/g, '');

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) {
    throw new Error('value is not valid base64.');
  }

  const bytes: number[] = [];

  for (let index = 0; index < clean.length; index += 4) {
    const chunk = clean.slice(index, index + 4);
    const values = [...chunk].map((char) => (char === '=' ? 0 : BASE64.indexOf(char)));
    const combined = (values[0] << 18) | (values[1] << 12) | (values[2] << 6) | values[3];
    bytes.push((combined >> 16) & 255);
    if (chunk[2] !== '=') bytes.push((combined >> 8) & 255);
    if (chunk[3] !== '=') bytes.push(combined & 255);
  }

  return Uint8Array.from(bytes);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return decodeURIComponent(
    [...bytes].map((byte) => `%${byte.toString(16).padStart(2, '0')}`).join('')
  );
}

export async function hashEncode({
  action,
  value,
  key,
  algorithm = 'sha256',
}: {
  action: 'hash' | 'hmac' | 'uuid' | 'base64_encode' | 'base64_decode';
  value?: string;
  key?: string;
  algorithm?: HashAlgorithm;
}): Promise<string> {
  if (action === 'uuid') {
    const { randomUUID } = await import('expo-crypto');
    return randomUUID();
  }

  if (value === undefined) {
    throw new Error(`value is required for ${action}.`);
  }

  if (action === 'base64_encode') {
    return bytesToBase64(utf8ToBytes(value));
  }

  if (action === 'base64_decode') {
    return bytesToUtf8(base64ToBytes(value));
  }

  const digest = algorithm === 'sha512' ? sha512 : sha256;

  if (action === 'hmac') {
    if (!key) throw new Error('key is required for hmac.');
    return bytesToHex(hmac(digest, utf8ToBytes(key), utf8ToBytes(value)));
  }

  return bytesToHex(digest(utf8ToBytes(value)));
}
