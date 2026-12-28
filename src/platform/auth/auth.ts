import { getRandomBytes } from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { SQLiteDatabase } from 'expo-sqlite';

import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  verifyPassword,
} from '@/platform/auth/password';
import { isValidEmail, normalizeEmail } from '@/shared/utils/validation';

export const MIN_PASSWORD_LENGTH = 8;

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export type User = {
  id: number;
  name: string;
  email: string;
  createdAt: number;
};

type UserRow = {
  id: number;
  name: string;
  email: string;
  created_at: number;
};

type UserWithPasswordRow = UserRow & {
  password_hash: string;
  password_salt: string;
};

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at,
  };
}

function hashSessionToken(token: string): string {
  return bytesToHex(sha256(utf8ToBytes(token)));
}

async function createSession(db: SQLiteDatabase, userId: number): Promise<string> {
  const token = bytesToHex(getRandomBytes(32));
  const now = Date.now();

  await db.runAsync('DELETE FROM sessions WHERE expires_at <= ?', now);
  await db.runAsync(
    'INSERT INTO sessions (user_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?)',
    userId,
    hashSessionToken(token),
    now,
    now + SESSION_DURATION_MS
  );

  return token;
}

export type SignUpInput = {
  name: string;
  email: string;
  password: string;
};

export type SignInInput = {
  email: string;
  password: string;
};

export async function signUpWithEmail(
  db: SQLiteDatabase,
  input: SignUpInput
): Promise<{ user: User; token: string }> {
  const name = input.name.trim();
  const email = normalizeEmail(input.email);

  if (name.length < 2) {
    throw new AuthError('Please enter your name.');
  }

  if (!isValidEmail(email)) {
    throw new AuthError('Enter a valid email address.');
  }

  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new AuthError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  if (input.password.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError(`Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }

  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM users WHERE email = ?',
    email
  );

  if (existing) {
    throw new AuthError('An account with this email already exists.');
  }

  const salt = bytesToHex(getRandomBytes(16));
  const passwordHash = await hashPassword(input.password, salt);
  const createdAt = Date.now();

  const result = await db.runAsync(
    'INSERT INTO users (name, email, password_hash, password_salt, created_at) VALUES (?, ?, ?, ?, ?)',
    name,
    email,
    passwordHash,
    salt,
    createdAt
  );

  const user: User = {
    id: result.lastInsertRowId,
    name,
    email,
    createdAt,
  };

  const token = await createSession(db, user.id);
  return { user, token };
}

export async function signInWithEmail(
  db: SQLiteDatabase,
  input: SignInInput
): Promise<{ user: User; token: string }> {
  const email = normalizeEmail(input.email);

  if (
    !isValidEmail(email) ||
    input.password.length === 0 ||
    input.password.length > MAX_PASSWORD_LENGTH
  ) {
    throw new AuthError('Enter your email and password.');
  }

  const row = await db.getFirstAsync<UserWithPasswordRow>(
    'SELECT id, name, email, password_hash, password_salt, created_at FROM users WHERE email = ?',
    email
  );

  if (!row) {
    throw new AuthError('Email or password is incorrect.');
  }

  const verification = await verifyPassword(
    input.password,
    row.password_salt,
    row.password_hash
  );

  if (!verification.valid) {
    throw new AuthError('Email or password is incorrect.');
  }

  if (verification.needsRehash) {
    const upgradedHash = await hashPassword(input.password, row.password_salt);
    await db.runAsync(
      'UPDATE users SET password_hash = ? WHERE id = ?',
      upgradedHash,
      row.id
    );
  }

  const user = toUser(row);
  const token = await createSession(db, user.id);
  return { user, token };
}

export async function getUserForSession(
  db: SQLiteDatabase,
  token: string
): Promise<User | null> {
  const row = await db.getFirstAsync<UserRow>(
    `SELECT u.id, u.name, u.email, u.created_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    hashSessionToken(token),
    Date.now()
  );

  return row ? toUser(row) : null;
}

/** Accounts stored on this device, available for local account switching. */
export async function listLocalAccounts(db: SQLiteDatabase): Promise<User[]> {
  const rows = await db.getAllAsync<UserRow>(
    'SELECT id, name, email, created_at FROM users ORDER BY name COLLATE NOCASE, id'
  );

  return rows.map(toUser);
}

/**
 * Starts a new session for an existing local account. The previous session is
 * left intact so switching back does not require signing in again.
 */
export async function switchAccount(
  db: SQLiteDatabase,
  userId: number
): Promise<{ user: User; token: string }> {
  const row = await db.getFirstAsync<UserRow>(
    'SELECT id, name, email, created_at FROM users WHERE id = ?',
    userId
  );

  if (!row) {
    throw new AuthError('That account is no longer available on this device.');
  }

  const token = await createSession(db, userId);
  return { user: toUser(row), token };
}

export async function destroySession(db: SQLiteDatabase, token: string): Promise<void> {
  await db.runAsync('DELETE FROM sessions WHERE token_hash = ?', hashSessionToken(token));
}
