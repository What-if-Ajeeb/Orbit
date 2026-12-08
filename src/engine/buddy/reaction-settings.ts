import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import type { BuddyAgentEvent } from '@/engine/buddy/events';

/**
 * Device-level Buddy reaction preference. Stored outside SQLite so changing it
 * needs no migration; older installs fall back to Full.
 */
export type BuddyReactionMode = 'off' | 'minimal' | 'full';

const SETTINGS_KEY = 'orbit.buddy.reactions.v1';
const DEFAULT_MODE: BuddyReactionMode = 'full';

type WebStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function getWebStorage(): WebStorage | null {
  return (globalThis as { localStorage?: WebStorage }).localStorage ?? null;
}

function normalizeMode(value: unknown): BuddyReactionMode {
  return value === 'off' || value === 'minimal' || value === 'full' ? value : DEFAULT_MODE;
}

/** Minimal keeps only agent events that need the user's attention. */
const MINIMAL_EVENTS: ReadonlySet<BuddyAgentEvent['type']> = new Set<BuddyAgentEvent['type']>([
  'approval_required',
  'task_failed',
]);

/**
 * Buddy chat and pet-care reactions are intentionally out of scope here; the
 * preference only controls observations produced by agent activity.
 */
export function isReactionAllowed(mode: BuddyReactionMode, event: BuddyAgentEvent): boolean {
  if (event.source === 'buddy') return true;
  if (mode === 'off') return false;
  if (mode === 'minimal') return MINIMAL_EVENTS.has(event.type);
  return true;
}

export async function loadBuddyReactionMode(): Promise<BuddyReactionMode> {
  try {
    if (Platform.OS === 'web') {
      const raw = getWebStorage()?.getItem(SETTINGS_KEY);
      return raw ? normalizeMode(JSON.parse(raw)) : DEFAULT_MODE;
    }

    const raw = await SecureStore.getItemAsync(SETTINGS_KEY);
    return raw ? normalizeMode(JSON.parse(raw)) : DEFAULT_MODE;
  } catch (error) {
    console.warn('Could not load Buddy reaction settings.', error);
    return DEFAULT_MODE;
  }
}

export async function saveBuddyReactionMode(mode: BuddyReactionMode): Promise<BuddyReactionMode> {
  const normalized = normalizeMode(mode);
  const raw = JSON.stringify(normalized);

  if (Platform.OS === 'web') {
    getWebStorage()?.setItem(SETTINGS_KEY, raw);
    return normalized;
  }

  await SecureStore.setItemAsync(SETTINGS_KEY, raw);
  return normalized;
}
