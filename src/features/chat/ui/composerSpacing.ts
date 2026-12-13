/** Minimum breathing room above the software keyboard or gesture bar. */
export const COMPOSER_BOTTOM_GAP = 8;

/**
 * The composer never touches the keyboard or the gesture bar.
 * Keyboard open: a small fixed gap (Android resize already moved the window).
 * Keyboard closed: at least the device safe area, never less than the gap.
 */
export function composerBottomPadding(keyboardVisible: boolean, safeBottom: number): number {
  if (keyboardVisible) {
    return COMPOSER_BOTTOM_GAP;
  }

  const bottom = Number.isFinite(safeBottom) && safeBottom > 0 ? safeBottom : 0;
  return Math.max(bottom, COMPOSER_BOTTOM_GAP);
}

/** Follow-up chips stay quiet while the keyboard is open or a draft exists. */
export function shouldShowFollowUps(keyboardVisible: boolean, draft: string): boolean {
  return !keyboardVisible && draft.trim().length === 0;
}
