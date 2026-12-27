import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import type { BuddyAgentEvent } from '@/engine/buddy/events';

/**
 * Device-level Buddy reaction preference. Stored outside SQLite so changing it
 * needs no migration; fresh installs default to Full and unknown/legacy values
 * never silently turn Full into Off.
 */
export type BuddyReactionMode = 'off' | 'minimal' | 'full';

export const BUDDY_REACTION_SETTINGS_KEY = 'orbit.buddy.reactions.v1';
const SETTINGS_KEY = BUDDY_REACTION_SETTINGS_KEY;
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
  if (value === 'off' || value === 'minimal' || value === 'full') return value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const mode = (value as { mode?: unknown }).mode;
    if (mode === 'off' || mode === 'minimal' || mode === 'full') return mode;
  }
  // Legacy booleans: an old disabled flag maps to Minimal, never Off, so an
  // existing Full user cannot be silently muted by a migration.
  if (value === true) return 'full';
  if (value === false) return 'minimal';
  return DEFAULT_MODE;
}

/** Minimal keeps errors, approvals and addressed-by-name. */
const MINIMAL_EVENTS: ReadonlySet<BuddyAgentEvent['type']> = new Set<BuddyAgentEvent['type']>([
  'approval_required',
  'approval_granted',
  'approval_denied',
  'task_failed',
  'error',
  'addressed_by_name',
]);

export function isReactionAllowed(mode: BuddyReactionMode, event: BuddyAgentEvent): boolean {
  if (mode === 'off') return false;
  if (mode === 'minimal') {
    return MINIMAL_EVENTS.has(event.type);
  }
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
