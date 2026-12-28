import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

export const PASSWORD_SCHEME = 'pbkdf2-sha256';
export const PBKDF2_ITERATIONS = 120_000;
export const MAX_PASSWORD_LENGTH = 1024;

// Legacy hashes were stored as the bare 64-character hex digest using this
// iteration count. They stay valid and are upgraded on the next sign-in.
const LEGACY_ITERATIONS = 120_000;
const MIN_ITERATIONS = 10_000;
const MAX_ITERATIONS = 2_000_000;

export type PasswordVerification = {
  valid: boolean;
  /** True when the stored hash should be rewritten after a successful login. */
  needsRehash: boolean;
};

type ParsedHash = {
  iterations: number;
  hashHex: string;
  legacy: boolean;
};

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }

  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

export function parsePasswordHash(stored: string): ParsedHash | null {
  const value = stored.trim();

  if (/^[0-9a-f]{64}$/i.test(value)) {
    return { iterations: LEGACY_ITERATIONS, hashHex: value.toLowerCase(), legacy: true };
  }

  const parts = value.split('$');

  if (parts.length !== 3 || parts[0] !== PASSWORD_SCHEME) {
    return null;
  }

  const iterations = Number(parts[1]);

  if (
    !Number.isInteger(iterations) ||
    iterations < MIN_ITERATIONS ||
    iterations > MAX_ITERATIONS ||
    !/^[0-9a-f]{64}$/i.test(parts[2])
  ) {
    return null;
  }

  return { iterations, hashHex: parts[2].toLowerCase(), legacy: false };
}

export async function derivePasswordHash(
  password: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS
): Promise<string> {
  const hash = await pbkdf2Async(
    sha256,
    utf8ToBytes(password),
    hexToBytes(saltHex),
    { c: iterations, dkLen: 32 }
  );
  return bytesToHex(hash);
}

export async function hashPassword(
  password: string,
  saltHex: string,
  iterations = PBKDF2_ITERATIONS
): Promise<string> {
  const derived = await derivePasswordHash(password, saltHex, iterations);
  return `${PASSWORD_SCHEME}$${iterations}$${derived}`;
}

export async function verifyPassword(
  password: string,
  saltHex: string,
  stored: string
): Promise<PasswordVerification> {
  const parsed = parsePasswordHash(stored);

  if (!parsed) {
    return { valid: false, needsRehash: false };
  }

  let derived: string;

  try {
    derived = await derivePasswordHash(password, saltHex, parsed.iterations);
  } catch {
    return { valid: false, needsRehash: false };
  }

  const valid = constantTimeEqual(derived, parsed.hashHex);

  return {
    valid,
    needsRehash:
      valid &&
      (parsed.legacy ||
        parsed.iterations !== PBKDF2_ITERATIONS ||
        !stored.startsWith(`${PASSWORD_SCHEME}$`)),
  };
}
