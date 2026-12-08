/**
 * Deterministic, per-buddy identity "bones".
 *
 * These values are computed on demand from the buddy id and species id. They
 * are not stored, never affect XP/bond/rewards and do not imply anything about
 * model quality or permissions. Only the starter shiny decision is stored, as
 * part of the chosen current form.
 */

import { getPersonality } from '@/engine/buddy/personality';
import type { BuddyRarity, PersonalityProfile } from '@/engine/buddy/types';

export const BUDDY_IDENTITY_STAT_KEYS = [
  'debugging',
  'patience',
  'chaos',
  'wisdom',
  'snark',
] as const;

export type BuddyIdentityStatKey = (typeof BUDDY_IDENTITY_STAT_KEYS)[number];

export const BUDDY_IDENTITY_STAT_LABELS = [
  'DEBUGGING',
  'PATIENCE',
  'CHAOS',
  'WISDOM',
  'SNARK',
] as const;

export const BUDDY_IDENTITY_STAT_LABEL_BY_KEY: Record<BuddyIdentityStatKey, string> = {
  debugging: 'DEBUGGING',
  patience: 'PATIENCE',
  chaos: 'CHAOS',
  wisdom: 'WISDOM',
  snark: 'SNARK',
};

export type BuddyIdentityStats = Record<BuddyIdentityStatKey, number>;

export type BuddyEyeStyle = 'bright' | 'sleepy' | 'wink' | 'wide' | 'sly';

export interface BuddyBones {
  stats: BuddyIdentityStats;
  peakStat: BuddyIdentityStatKey;
  dumpStat: BuddyIdentityStatKey;
  eyeStyle: BuddyEyeStyle;
  quirkId: string;
}

/** Minimum score by the current form's rarity, before the 0-100 clamp. */
export const BUDDY_RARITY_STAT_FLOOR: Record<BuddyRarity, number> = {
  common: 15,
  advanced: 25,
  shiny: 30,
  mythical: 40,
};

const EYE_STYLES: readonly BuddyEyeStyle[] = ['bright', 'sleepy', 'wink', 'wide', 'sly'];

const QUIRK_LINES: Record<string, string> = {
  'counts-stars': 'Counts stars when stuck, then starts again.',
  'maps-constellations': 'Turns messy problems into little star maps.',
  'names-tools': 'Gives every tiny tool a ridiculous nickname.',
  'checks-twice': 'Checks twice, then quietly checks once more.',
  'collects-tabs': 'Collects browser tabs like souvenir postcards.',
  'hums-solutions': 'Hums a tune when the answer finally appears.',
  'sends-postcards': 'Sends itself postcards from hard tasks.',
  'keeps-pocket-notes': 'Keeps pocket notes about tiny victories.',
  'spots-patterns': 'Spots patterns in the most unlikely places.',
  'takes-naps': 'Takes heroic naps before big debugging sessions.',
};

const QUIRK_IDS = Object.keys(QUIRK_LINES);

/** FNV-1a. Stable across JS runtimes, unlike Math.random(). */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** mulberry32: tiny, fast, deterministic PRNG. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A separate salt keeps the 1% starter-shiny roll independent from the first
 * random values used to build the five stats.
 */
export function createBuddyRandom(buddyId: string, speciesId: string, salt = ''): () => number {
  const suffix = salt ? `:${salt}` : '';
  return mulberry32(fnv1a(`${buddyId}:${speciesId}${suffix}`));
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Personality-to-stat mapping (all source traits are 0-100):
 *
 * - debugging = intelligence + curiosity, averaged
 * - patience = calm proxy (emotional sensitivity + confidence) minus energy
 * - chaos = playfulness + energy, averaged
 * - wisdom = intelligence + emotional sensitivity, averaged
 * - snark = humor minus empathy (emotional sensitivity)
 *
 * "Calm" and "empathy" are not separate fields; the existing profile's
 * emotional sensitivity, confidence and humor are the documented proxies.
 */
function baseStats(profile: PersonalityProfile): BuddyIdentityStats {
  const calm = (profile.emotionalSensitivity + profile.confidence) / 2;
  return {
    debugging: (profile.intelligence + profile.curiosity) / 2,
    patience: calm - profile.energy / 4,
    chaos: (profile.playfulness + profile.energy) / 2,
    wisdom: (profile.intelligence + profile.emotionalSensitivity) / 2,
    snark: profile.humor - profile.emotionalSensitivity / 2,
  };
}

/** Pure: the same input always produces the same object. */
export function rollBones(
  buddyId: string,
  speciesId: string,
  formRarity: BuddyRarity
): BuddyBones {
  const random = createBuddyRandom(buddyId, speciesId);
  const base = baseStats(getPersonality(speciesId));
  const floor = BUDDY_RARITY_STAT_FLOOR[formRarity];

  const varied = {} as BuddyIdentityStats;
  BUDDY_IDENTITY_STAT_KEYS.forEach((key) => {
    varied[key] = base[key] + Math.round(random() * 30 - 15);
  });

  // The marked peak and dump are the highest and lowest seeded values, so the
  // +20/-25 modifiers reinforce the bars shown on the profile card.
  let peakIndex = 0;
  let dumpIndex = 0;
  BUDDY_IDENTITY_STAT_KEYS.forEach((key, index) => {
    if (varied[key] > varied[BUDDY_IDENTITY_STAT_KEYS[peakIndex]!]) peakIndex = index;
    if (varied[key] < varied[BUDDY_IDENTITY_STAT_KEYS[dumpIndex]!]) dumpIndex = index;
  });
  if (dumpIndex === peakIndex) dumpIndex = (peakIndex + 1) % BUDDY_IDENTITY_STAT_KEYS.length;

  const stats = {} as BuddyIdentityStats;
  BUDDY_IDENTITY_STAT_KEYS.forEach((key, index) => {
    const peakBonus = index === peakIndex ? 20 : 0;
    const dumpPenalty = index === dumpIndex ? 25 : 0;
    stats[key] = clampScore(Math.max(floor, varied[key] + peakBonus - dumpPenalty));
  });

  const eyeStyle = EYE_STYLES[Math.floor(random() * EYE_STYLES.length)] ?? 'bright';
  const quirkId = QUIRK_IDS[Math.floor(random() * QUIRK_IDS.length)] ?? 'counts-stars';

  return {
    stats,
    peakStat: BUDDY_IDENTITY_STAT_KEYS[peakIndex]!,
    dumpStat: BUDDY_IDENTITY_STAT_KEYS[dumpIndex]!,
    eyeStyle,
    quirkId,
  };
}

const bonesCache = new Map<string, BuddyBones>();

function cloneBones(bones: BuddyBones): BuddyBones {
  return { ...bones, stats: { ...bones.stats } };
}

/** Memoized on-demand accessor. Nothing is written to storage. */
export function getBuddyBones(
  buddyId: string,
  speciesId: string,
  formRarity: BuddyRarity
): BuddyBones {
  const key = `${buddyId}:${speciesId}:${formRarity}`;
  const cached = bonesCache.get(key);
  if (cached) return cloneBones(cached);

  const bones = rollBones(buddyId, speciesId, formRarity);
  bonesCache.set(key, bones);
  return cloneBones(bones);
}

/** 1% starter-shiny roll. Existing buddies are never re-rolled. */
export function rollStarterShiny(buddyId: string, speciesId: string): boolean {
  return createBuddyRandom(buddyId, speciesId, 'shiny')() < 0.01;
}

/** Local template quirk used until/unless the user explicitly asks for a Soul. */
export function getBuddyQuirkLine(bones: BuddyBones): string {
  return QUIRK_LINES[bones.quirkId] ?? 'Has its own quiet way of helping.';
}
