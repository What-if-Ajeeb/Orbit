import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getOrCreateDatabaseKey,
  prepareDatabaseEncryption,
  resetDatabaseKeyCacheForTests,
  unlockEncryptedDatabase,
} from '@/platform/database/encryption';

const state = vi.hoisted(() => ({
  secure: new Map<string, string>(),
  secureOptions: [] as unknown[],
  files: new Map<string, { exists: boolean; bytes: Uint8Array }>(),
  opened: [] as string[],
  cipherVersionRow: null as Record<string, unknown> | null,
  exportWritesTemp: false,
  closed: 0,
}));

const SQLITE_HEADER = new Uint8Array([
  0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66,
  0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00,
]);

vi.mock('expo-crypto', () => ({
  getRandomBytes: (length: number) => new Uint8Array(length).fill(0xab),
}));

vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'when-unlocked-this-device-only',
  getItemAsync: vi.fn(async (key: string) => state.secure.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string, options: unknown) => {
    state.secure.set(key, value);
    state.secureOptions.push(options);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    state.secure.delete(key);
  }),
}));

vi.mock('expo-file-system', () => {
  const FileMode = { ReadOnly: 'readOnly' };

  class MockFile {
    uri: string;

    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }

    get exists() {
      return state.files.get(this.uri)?.exists ?? false;
    }

    async bytes() {
      return state.files.get(this.uri)?.bytes ?? new Uint8Array();
    }

    open() {
      const bytes = state.files.get(this.uri)?.bytes ?? new Uint8Array();
      return {
        async readBytes(length: number) {
          return bytes.subarray(0, length);
        },
        close: vi.fn(),
      };
    }

    delete() {
      state.files.delete(this.uri);
    }

    async move(destination: MockFile) {
      const entry = state.files.get(this.uri);
      state.files.delete(this.uri);
      if (entry) {
        state.files.set(destination.uri, entry);
      }
      this.uri = destination.uri;
    }
  }

  return { File: MockFile, FileMode };
});

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-sqlite', () => ({
  defaultDatabaseDirectory: 'file:///data/sqlite',
  openDatabaseAsync: vi.fn(async (name: string) => {
    state.opened.push(name);
    return {
      execAsync: vi.fn(async () => undefined),
      getFirstAsync: vi.fn(async (sql: string) => {
        if (sql.includes('cipher_version')) return state.cipherVersionRow;
        if (sql.includes('pragma_database_list')) {
          return { file: '/data/sqlite/orbit.db' };
        }
        if (sql.includes('quick_check')) return { quick_check: 'ok' };
        return null;
      }),
      getAllAsync: vi.fn(async (sql: string) => {
        if (state.exportWritesTemp && sql.includes('sqlcipher_export')) {
          state.files.set('file:///data/sqlite/orbit.db.encrypted.tmp', {
            exists: true,
            bytes: new Uint8Array(32).fill(0x5a),
          });
        }
        return [];
      }),
      closeAsync: vi.fn(async () => {
        state.closed += 1;
      }),
    };
  }),
}));

beforeEach(() => {
  state.secure.clear();
  state.secureOptions.length = 0;
  state.files.clear();
  state.opened.length = 0;
  state.cipherVersionRow = null;
  state.exportWritesTemp = false;
  state.closed = 0;
  resetDatabaseKeyCacheForTests();
});

describe('database encryption key handling', () => {
  it('generates and stores a device-bound key with protected accessibility', async () => {
    const key = await getOrCreateDatabaseKey();

    expect(key).toBe('ab'.repeat(32));
    expect(state.secure.get('orbit.database.encryption.key.v1')).toBe(key);
    expect(state.secureOptions[0]).toEqual({
      keychainAccessible: 'when-unlocked-this-device-only',
    });

    await getOrCreateDatabaseKey();
    expect(state.secureOptions).toHaveLength(1);
  });

  it('fails closed when a stored key is malformed', async () => {
    state.secure.set('orbit.database.encryption.key.v1', 'not-a-key');

    await expect(getOrCreateDatabaseKey()).rejects.toThrow(/invalid/i);
    expect(state.secure.get('orbit.database.encryption.key.v1')).toBe('not-a-key');
  });

  it('sets the SQLCipher raw key before any database query', async () => {
    const execAsync = vi.fn(async () => undefined);
    const db = { execAsync } as unknown as Parameters<typeof unlockEncryptedDatabase>[0];

    await unlockEncryptedDatabase(db);

    const key = await getOrCreateDatabaseKey();
    expect(execAsync).toHaveBeenCalledWith(`PRAGMA key = "x'${key}'";`);
  });
});

describe('plaintext database bootstrap', () => {
  it('does nothing when the database file does not exist yet', async () => {
    await expect(prepareDatabaseEncryption()).resolves.toBe('no-database');
    expect(state.opened).toEqual([]);
  });

  it('treats non-SQLite headers as already encrypted', async () => {
    state.files.set('file:///data/sqlite/orbit.db', {
      exists: true,
      bytes: new Uint8Array(16),
    });

    await expect(prepareDatabaseEncryption()).resolves.toBe('already-encrypted');
    expect(state.opened).toEqual([]);
  });

  it('leaves plaintext intact when the native build has no SQLCipher support', async () => {
    state.files.set('file:///data/sqlite/orbit.db', {
      exists: true,
      bytes: SQLITE_HEADER,
    });

    await expect(prepareDatabaseEncryption()).resolves.toBe('unsupported');
    expect(state.opened).toEqual(['orbit.db']);
    expect(state.closed).toBe(1);
    expect(state.files.get('file:///data/sqlite/orbit.db')?.exists).toBe(true);
  });
});
describe('plaintext to SQLCipher migration', () => {
  it('exports, verifies and atomically replaces the plaintext database', async () => {
    state.cipherVersionRow = { cipher_version: '4.5.6' };
    state.exportWritesTemp = true;
    state.files.set('file:///data/sqlite/orbit.db', {
      exists: true,
      bytes: SQLITE_HEADER,
    });
    state.files.set('file:///data/sqlite/orbit.db-wal', {
      exists: true,
      bytes: new Uint8Array(4),
    });

    await expect(prepareDatabaseEncryption()).resolves.toBe('migrated');

    const original = state.files.get('file:///data/sqlite/orbit.db');
    expect(original?.exists).toBe(true);
    expect(Array.from(original?.bytes ?? [])).toEqual(Array(32).fill(0x5a));
    expect(state.files.has('file:///data/sqlite/orbit.db.plaintext.bak')).toBe(false);
    expect(state.files.has('file:///data/sqlite/orbit.db.encrypted.tmp')).toBe(false);
    expect(state.files.has('file:///data/sqlite/orbit.db-wal')).toBe(false);
    expect(state.opened).toEqual([
      'orbit.db',
      'orbit.db.encrypted.tmp',
      'orbit.db',
    ]);
    expect(state.closed).toBe(3);
  });
});
