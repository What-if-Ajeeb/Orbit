import { AccessibilityInfo } from 'react-native';

/** Screen-reader announcement seam; safe on platforms without the native API. */
export function announce(message: string): void {
  AccessibilityInfo.announceForAccessibility?.(message);
}
