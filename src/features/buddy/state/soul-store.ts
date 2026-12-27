/**
 * Persisted per-Buddy soul copy using existing device storage conventions.
 * No SQLite schema change is needed.
 */

import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import type { BuddySoul } from '@/engine/buddy/soul';

const SETTINGS_KEY = 'orbit.buddy.soul.v1';

type StoredSoul = BuddySoul & { createdAt: number };
type SoulMap = Record<string, StoredSoul>;

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

function normalizeMap(raw: unknown): SoulMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: SoulMap = {};
  for (const [buddyId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const item = value as Partial<StoredSoul>;
    if (typeof item.text !== 'string' || !item.text.trim()) continue;
    result[buddyId] = {
      text: item.text,
      source: item.source === 'ai' ? 'ai' : 'local',
      offline: item.offline === true,
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
    };
  }
  return result;
}

async function readMap(): Promise<SoulMap> {
  try {
    const raw =
      Platform.OS === 'web'
        ? getWebStorage()?.getItem(SETTINGS_KEY) ?? null
        : await SecureStore.getItemAsync(SETTINGS_KEY);
    return raw ? normalizeMap(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

async function writeMap(map: SoulMap): Promise<void> {
  const raw = JSON.stringify(map);
  if (Platform.OS === 'web') {
    getWebStorage()?.setItem(SETTINGS_KEY, raw);
    return;
  }
  await SecureStore.setItemAsync(SETTINGS_KEY, raw);
}

export async function loadBuddySoul(buddyId: string): Promise<BuddySoul | null> {
  const map = await readMap();
  const stored = map[buddyId];
  if (!stored) return null;
  return { text: stored.text, source: stored.source, offline: stored.offline };
}

export async function saveBuddySoul(buddyId: string, soul: BuddySoul): Promise<void> {
  try {
    const map = await readMap();
    map[buddyId] = { ...soul, createdAt: map[buddyId]?.createdAt ?? Date.now() };
    await writeMap(map);
  } catch (error) {
    console.warn('Could not save Buddy soul.', error);
  }
}
