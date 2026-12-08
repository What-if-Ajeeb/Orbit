import * as Haptics from 'expo-haptics';

export type HapticKind = 'selection' | 'light' | 'medium' | 'success' | 'warning';

/**
 * Small, safe haptic wrapper. Haptics are feedback, never a requirement: the
 * call is dropped when the platform has no motor or the user disabled them.
 */
export function haptic(kind: HapticKind = 'light'): void {
  try {
    switch (kind) {
      case 'selection':
        void Haptics.selectionAsync().catch(() => undefined);
        return;
      case 'success':
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined
        );
        return;
      case 'warning':
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
          () => undefined
        );
        return;
      case 'medium':
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        return;
      default:
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    }
  } catch {
    // Haptics are optional; never let them break an interaction.
  }
}
