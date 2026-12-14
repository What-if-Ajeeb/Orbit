import { friendlyStepLabel } from '@/features/chat';

export type VoiceTurnPhase = 'listening' | 'thinking' | 'speaking' | 'paused';

/**
 * One calm line for the voice screen. Tool names are mapped, never shown.
 */
export function voiceStatusLine(phase: VoiceTurnPhase, toolName?: string | null): string {
  if (phase === 'listening') return 'Listening';
  if (phase === 'speaking') return 'Speaking';
  if (phase === 'paused') return 'Paused';
  return friendlyStepLabel(toolName);
}
