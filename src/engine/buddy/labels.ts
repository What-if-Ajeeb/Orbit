import { getSpecies } from '@/engine/buddy/species';

const ITEM_LABELS: Record<string, string> = {
  fire_core: 'Fire Core',
  storm_core: 'Storm Core',
  shadow_core: 'Shadow Core',
  mythic_shard: 'Mythic Shard',
  lunar_core: 'Lunar Core',
  solar_core: 'Solar Core',
  heart_core: 'Heart Core',
  coral_core: 'Coral Core',
  mist_core: 'Mist Core',
  bolt_core: 'Bolt Core',
  aurora_core: 'Aurora Core',
  moon_core: 'Moon Core',
  bloom_core: 'Bloom Core',
  oak_core: 'Oak Core',
  lotus_core: 'Lotus Core',
  iron_core: 'Iron Core',
  neon_core: 'Neon Core',
  sun_core: 'Sun Core',
};

const EVENT_LABELS: Record<string, string> = {
  task_created: 'Task created',
  task_started: 'Task started',
  task_completed: 'Task completed',
  task_failed: 'Task failed',
  tool_started: 'Tool started',
  tool_completed: 'Tool completed',
  tool_failed: 'Tool failed',
  approval_required: 'Approval needed',
  agent_idle: 'Agent idle',
  user_interaction: 'Interaction',
  chat_message: 'Chat message',
  error: 'Error',
};

const ATTRIBUTE_LABELS: Record<string, string> = {
  intelligence: 'Intelligence',
  friendliness: 'Friendliness',
  curiosity: 'Curiosity',
  playfulness: 'Playfulness',
  emotionalSensitivity: 'Emotional sensitivity',
  confidence: 'Confidence',
  energy: 'Energy',
  humor: 'Humor',
};

const PRESENTATION_LABELS: Record<string, string> = {
  inline: 'In chat',
  docked: 'Docked',
  history_only: 'History only',
  suppressed: 'Suppressed',
};

const REWARD_ACTION_LABELS: Record<string, string> = {
  taskComplete: 'Tasks',
  taskCompleteHighPriority: 'High-priority tasks',
  chatMessage: 'Chat messages',
  dailyLogin: 'Daily login',
  dailyInteraction: 'Interactions',
  evolutionBonus: 'Evolutions',
};

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function buddyItemLabel(itemId: string): string {
  return ITEM_LABELS[itemId] ?? titleCase(itemId);
}

export function buddyEventLabel(eventType: string): string {
  return EVENT_LABELS[eventType] ?? titleCase(eventType);
}

export function buddyAttributeLabel(key: string): string {
  return ATTRIBUTE_LABELS[key] ?? titleCase(key);
}

export function buddyAnimationLabel(state: string): string {
  return titleCase(state);
}

export function buddyMoodLabel(mood: string): string {
  return titleCase(mood);
}

export function buddyPresentationLabel(presentation: string): string {
  return PRESENTATION_LABELS[presentation] ?? titleCase(presentation);
}

export function buddySpeciesLabel(speciesId: string): string {
  return getSpecies(speciesId)?.name ?? titleCase(speciesId);
}

export function buddyReasonLabel(reason: string): string {
  return titleCase(reason);
}

export function buddyRewardActionLabel(action: string): string {
  return REWARD_ACTION_LABELS[action] ?? titleCase(action);
}
