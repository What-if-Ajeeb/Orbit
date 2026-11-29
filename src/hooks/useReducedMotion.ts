import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Tracks the OS reduce-motion setting for scrolling and list animations. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;

    if (typeof AccessibilityInfo.isReduceMotionEnabled === 'function') {
      void AccessibilityInfo.isReduceMotionEnabled()
        .then((enabled) => {
          if (active) {
            setReduced(enabled);
          }
        })
        .catch(() => undefined);
    }

    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
      if (active) {
        setReduced(enabled);
      }
    });

    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);

  return reduced;
}
