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

/**
 * Converts the native TextInput content height into the rendered input height.
 * Android's `contentSize.height` already includes the input's vertical padding,
 * while iOS reports only the text height, so only iOS needs the padding added.
 */
export function composerInputHeight({
  contentHeight,
  platform,
  verticalPadding,
  minHeight,
  maxHeight,
}: {
  contentHeight: number;
  platform: string;
  verticalPadding: number;
  minHeight: number;
  maxHeight: number;
}): number {
  if (!Number.isFinite(contentHeight)) {
    return minHeight;
  }

  const measured =
    platform === 'android' ? contentHeight : contentHeight + verticalPadding * 2;
  return Math.min(Math.max(measured, minHeight), maxHeight);
}

/** Keeps the whole composer near 40% of the window when the keyboard is open. */
export function capComposerInputHeight({
  baseMax,
  windowHeight,
  keyboardVisible,
  minHeight,
  reservedChrome,
}: {
  baseMax: number;
  windowHeight: number;
  keyboardVisible: boolean;
  minHeight: number;
  reservedChrome: number;
}): number {
  if (!keyboardVisible || !Number.isFinite(windowHeight)) {
    return baseMax;
  }

  const available = Math.floor(windowHeight * 0.4) - reservedChrome;
  return Math.min(baseMax, Math.max(minHeight, available));
}
