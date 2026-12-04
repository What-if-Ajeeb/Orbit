import type { LlmMessage } from '@/lib/ai/types';

export type VoicePhase = 'idle' | 'listening' | 'processing' | 'speaking' | 'error';

export const VOICE_SYSTEM_PROMPT = [
  'You are Orbit in voice mode. Reply in short spoken sentences.',
  'Keep answers under 80 words unless the user asks for detail.',
  'No markdown, no bullet lists, no code fences. Plain speech only.',
].join(' ');

export function buildVoiceMessages(
  history: { role: 'user' | 'assistant'; content: string }[],
  userText: string
): LlmMessage[] {
  const recent = history.slice(-4);
  const messages: LlmMessage[] = [
    { role: 'system', content: VOICE_SYSTEM_PROMPT },
    ...recent.map((item) => ({
      role: item.role,
      content: item.content,
    })),
    { role: 'user', content: userText },
  ];
  return messages;
}

export function phaseLabel(phase: VoicePhase): string {
  switch (phase) {
    case 'idle':
      return 'Tap the orb to talk';
    case 'listening':
      return 'Listening…';
    case 'processing':
      return 'Thinking…';
    case 'speaking':
      return 'Speaking…';
    case 'error':
      return 'Something went wrong';
    default:
      return '';
  }
}
