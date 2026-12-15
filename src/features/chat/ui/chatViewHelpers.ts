import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import type { AgentTaskStatus } from '@/engine/agent-runtime/types';
import { isAiConfigured, type AiProvider, type AiSettings } from '@/engine/ai/settings';
import { getForm, getSpecies } from '@/engine/buddy/species';
import type { UserBuddy } from '@/engine/buddy/types';
import type { PickedAttachment } from '@/engine/chat/chat-attachments';
import type { ChatAttachment } from '@/engine/chat/chat';
import type { HybridTaskState } from '@/engine/hybrid-agent/types';

export const CHANNEL_SINGLE_THREAD_MESSAGE =
  'This channel keeps one conversation. Start a new chat from the Chat tab.';
export const ALREADY_NEW_CHAT_MESSAGE = 'You are already in a new chat. Send a message to start.';

export const PROVIDER_LABELS: Record<AiProvider, string> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  gemini: 'Gemini',
  anthropic: 'Anthropic',
  mistral: 'Mistral',
  huggingface: 'Hugging Face',
  ollama: 'Ollama',
  openrouter: 'OpenRouter',
  custom: 'Custom',
};

export function buddyAddressNames(buddy: UserBuddy | null): string[] {
  if (!buddy) return [];
  return [
    buddy.nickname?.trim(),
    getForm(buddy.currentFormId)?.name,
    getSpecies(buddy.speciesId)?.name,
  ].filter((name): name is string => Boolean(name));
}

export function buddyDisplayName(buddy: UserBuddy): string {
  return (
    buddy.nickname?.trim() ||
    getForm(buddy.currentFormId)?.name ||
    getSpecies(buddy.speciesId)?.name ||
    'Buddy'
  );
}

export function describeAiMode(settings: AiSettings): string {
  if (!isAiConfigured(settings)) {
    return 'Local mode';
  }

  const model = settings.model.trim();
  const provider = PROVIDER_LABELS[settings.provider] ?? settings.provider;
  return model ? `${provider} · ${model}` : provider;
}

export function taskStatusLabel(status: AgentTaskStatus): string {
  if (status === 'completed') return 'completed';
  if (status === 'needs_review') return 'needs review';
  if (status === 'cancelled') return 'cancelled';
  if (status === 'failed') return 'failed';
  return status.replace(/_/g, ' ');
}

export function hybridStateLabel(state: HybridTaskState | undefined): string | null {
  if (!state) return null;
  return state
    .toLowerCase()
    .split('_')
    .join(' ');
}

export function lastIndexWhere<T>(items: T[], predicate: (item: T) => boolean): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (predicate(items[index])) {
      return index;
    }
  }

  return -1;
}

export function toPickedAttachment(attachment: ChatAttachment): PickedAttachment {
  return {
    id: attachment.id,
    name: attachment.name,
    kind: attachment.kind,
    mimeType: attachment.mimeType,
    uri: attachment.uri,
    size: attachment.size,
    data: attachment.textPreview ?? '',
  };
}

export function isNearBottom(event: NativeSyntheticEvent<NativeScrollEvent>): boolean {
  const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
  return contentSize.height - layoutMeasurement.height - contentOffset.y <= 80;
}
