export type ComposerPrimary = 'voice' | 'send' | 'stop' | 'hidden';

export type ComposerButtonState = {
  /** The round primary action, or hidden when voice is unavailable and empty. */
  primary: ComposerPrimary;
  /** Shows the separate Dictate mic button. */
  showMic: boolean;
};

export type ComposerButtonInput = {
  hasText: boolean;
  listening: boolean;
  responding: boolean;
  /** Defaults to true. False hides both voice controls while empty. */
  voiceAvailable?: boolean;
};

/**
 * Empty: Voice mode plus the Dictate mic.
 * Typing: Send only. Responding: Stop Orbit only.
 * Dictating: the mic is visible (Composer draws its stop state) and Voice mode
 * stays visible but disabled.
 */
export function composerButtonState({
  hasText,
  listening,
  responding,
  voiceAvailable = true,
}: ComposerButtonInput): ComposerButtonState {
  if (responding) return { primary: 'stop', showMic: false };
  if (listening) return { primary: 'voice', showMic: true };
  if (hasText) return { primary: 'send', showMic: false };
  if (!voiceAvailable) return { primary: 'hidden', showMic: false };
  return { primary: 'voice', showMic: true };
}
