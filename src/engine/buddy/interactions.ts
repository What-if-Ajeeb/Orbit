import type { SQLiteDatabase } from 'expo-sqlite';

import { publishUserInteraction } from '@/engine/buddy/event-sources';
import { getPersonality } from '@/engine/buddy/personality';
import { getForm, getSpecies } from '@/engine/buddy/species';
import { setBuddyMood } from '@/engine/buddy/store';
import type { BuddyAnimationState, BuddyMood, UserBuddy } from '@/engine/buddy/types';

export type BuddyInteraction = 'pet' | 'feed' | 'play' | 'train';

export type BuddyInteractionConfig = {
  mood: BuddyMood;
  animation: BuddyAnimationState;
  label: string;
};

export const BUDDY_INTERACTIONS: Record<BuddyInteraction, BuddyInteractionConfig> = {
  pet: { mood: 'calm', animation: 'petting', label: 'Pet' },
  feed: { mood: 'happy', animation: 'feeding', label: 'Feed' },
  play: { mood: 'happy', animation: 'playing', label: 'Play' },
  train: { mood: 'focused', animation: 'thinking', label: 'Train' },
};

export function buddyDisplayName(buddy: UserBuddy): string {
  return (
    buddy.nickname?.trim() ||
    getForm(buddy.currentFormId)?.name ||
    getSpecies(buddy.speciesId)?.name ||
    'Buddy'
  );
}

export function buddyInteractionMessage(
  buddy: UserBuddy,
  interaction: BuddyInteraction
): string {
  const name = buddyDisplayName(buddy);
  switch (interaction) {
    case 'pet':
      return `${name} loved that. Hearts are local only.`;
    case 'feed':
      return `${name} enjoyed the snack.`;
    case 'play':
      return `${name} had fun playing.`;
    case 'train':
      return `${name} finished a training session.`;
  }
}

export function buddyVoiceLine(buddy: UserBuddy): string {
  const personality = getPersonality(buddy.speciesId);
  return `${personality.greeting} I am feeling ${buddy.mood} today.`;
}

/**
 * Runs a local pet-care interaction. It only updates mood and publishes the
 * sanitized interaction event; the reaction ledger handles any daily reward.
 */
export async function performBuddyInteraction(
  db: SQLiteDatabase,
  userId: number,
  buddy: UserBuddy,
  interaction: BuddyInteraction,
  surface: 'buddy_home' | 'buddy_chat' = 'buddy_chat'
): Promise<{ buddy: UserBuddy; message: string }> {
  const config = BUDDY_INTERACTIONS[interaction];

  publishUserInteraction({
    userId,
    interaction,
    surface,
    occurrenceId: `${buddy.id}:${Date.now()}:${interaction}`,
  });

  const updated = await setBuddyMood(db, userId, buddy.id, config.mood);
  return { buddy: updated, message: buddyInteractionMessage(updated, interaction) };
}
