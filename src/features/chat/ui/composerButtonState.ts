export type ComposerButtonState = 'voice' | 'listening' | 'send' | 'stop';

export type ComposerButtonInput = {
  hasText: boolean;
  listening: boolean;
  responding: boolean;
};

/**
 * One morphing composer button.
 *
 * Responding outranks everything so a running turn can always be stopped.
 * Listening outranks send (the user is capturing voice), and text enables send.
 */
export function composerButtonState({
  hasText,
  listening,
  responding,
}: ComposerButtonInput): ComposerButtonState {
  if (responding) return 'stop';
  if (listening) return 'listening';
  return hasText ? 'send' : 'voice';
}
