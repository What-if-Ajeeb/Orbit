import { LayoutAnimation, Platform, UIManager } from 'react-native';

let androidEnabled = false;

/**
 * Animates the next list mutation (add, remove, reorder). This is a progressive
 * enhancement: if the platform does not support it, the data still updates
 * immediately. Callers skip it when reduced motion is on.
 */
export function animateNextLayout(): void {
  if (Platform.OS === 'android' && !androidEnabled) {
    androidEnabled = true;

    try {
      UIManager.setLayoutAnimationEnabledExperimental?.(true);
    } catch {
      // Fabric ignores this legacy switch; LayoutAnimation still updates safely.
    }
  }

  LayoutAnimation.configureNext({
    duration: 180,
    create: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
    },
    update: {
      type: LayoutAnimation.Types.easeInEaseOut,
    },
    delete: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
    },
  });
}
