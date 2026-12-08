import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestDatabase, type TestDatabase } from '@/testing/node-sqlite';
import { ensureStarterBuddy } from '@/engine/buddy/store';

let currentUuid = 'plain-1';
vi.mock('expo-crypto', () => ({ randomUUID: () => currentUuid }));

describe('ensureStarterBuddy', () => {
  let db: TestDatabase;

  beforeEach(() => {
    db = createTestDatabase();
    currentUuid = 'plain-1';
  });

  afterEach(() => {
    db.close();
  });

  it('uses the existing shiny form on a 1% starter hit', async () => {
    currentUuid = 'shiny-91';

    const buddy = await ensureStarterBuddy(db, 1);

    expect(buddy.currentFormId).toBe('fox_base_shiny');
    expect(buddy.unlockedForms).toEqual(['fox_base_shiny']);
  });

  it('keeps the base form when the starter roll misses', async () => {
    const buddy = await ensureStarterBuddy(db, 1);

    expect(buddy.currentFormId).toBe('fox_base');
    expect(buddy.unlockedForms).toEqual(['fox_base']);
  });

  it('never re-rolls an existing buddy', async () => {
    const first = await ensureStarterBuddy(db, 1);
    currentUuid = 'shiny-91';

    const second = await ensureStarterBuddy(db, 1);

    expect(second.id).toBe(first.id);
    expect(second.currentFormId).toBe('fox_base');
  });
});
