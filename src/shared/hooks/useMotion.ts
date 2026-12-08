import { useCallback, useEffect, useState } from 'react';
import { Animated, Easing } from 'react-native';

import { useReducedMotion } from '@/shared/hooks/useReducedMotion';

/**
 * Shared motion primitives.
 *
 * ORBIT motion answers an action: a press, a message arriving, a task moving
 * between states. It is short, low-travel, and always disabled when the OS asks
 * for reduced motion.
 */

const PRESS_IN_SPEED = 42;
const PRESS_OUT_SPEED = 26;

export type PressScale = {
  /** Apply to an Animated.View that wraps the pressable content. */
  animatedStyle: {
    transform: { scale: Animated.Value }[];
  };
  onPressIn: () => void;
  onPressOut: () => void;
};

/** Springs content down slightly while a finger is on it. */
export function usePressScale(scaleTo = 0.97): PressScale {
  const reducedMotion = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  const onPressIn = useCallback(() => {
    if (reducedMotion) {
      return;
    }

    Animated.spring(scale, {
      toValue: scaleTo,
      speed: PRESS_IN_SPEED,
      bounciness: 0,
      useNativeDriver: true,
    }).start();
  }, [reducedMotion, scale, scaleTo]);

  const onPressOut = useCallback(() => {
    if (reducedMotion) {
      return;
    }

    Animated.spring(scale, {
      toValue: 1,
      speed: PRESS_OUT_SPEED,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  }, [reducedMotion, scale]);

  return {
    animatedStyle: { transform: [{ scale }] },
    onPressIn,
    onPressOut,
  };
}

type EntranceOptions = {
  /** Stagger list items with a small increasing delay. */
  delay?: number;
  /** How far the content rises into place. Keep this at 10 or below. */
  offsetY?: number;
  duration?: number;
  enabled?: boolean;
};

export type EntranceStyle = {
  opacity: Animated.Value;
  transform: { translateY: Animated.AnimatedInterpolation<number> }[];
};

/** Fades and lifts content into place once, on mount. */
export function useEntrance({
  delay = 0,
  offsetY = 8,
  duration = 220,
  enabled = true,
}: EntranceOptions = {}): EntranceStyle {
  const reducedMotion = useReducedMotion();
  const [progress] = useState(
    () => new Animated.Value(enabled && !reducedMotion ? 0 : 1)
  );

  useEffect(() => {
    if (!enabled || reducedMotion) {
      progress.setValue(1);
      return;
    }

    const animation = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });

    animation.start();

    return () => animation.stop();
  }, [delay, duration, enabled, progress, reducedMotion]);

  return {
    opacity: progress,
    transform: [
      {
        translateY: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [offsetY, 0],
        }),
      },
    ],
  };
}

/**
 * A single attention pulse for live state (recording, running, needs review).
 * Stops and rests at full opacity when inactive or reduced motion is on.
 */
export function usePulse(active: boolean, min = 0.35, max = 1, duration = 900): Animated.Value {
  const reducedMotion = useReducedMotion();
  const [value] = useState(() => new Animated.Value(max));

  useEffect(() => {
    if (!active || reducedMotion) {
      value.setValue(max);
      return;
    }

    value.setValue(min);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(value, {
          toValue: max,
          duration,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(value, {
          toValue: min,
          duration,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );

    loop.start();

    return () => loop.stop();
  }, [active, duration, max, min, reducedMotion, value]);

  return value;
}

export type Bump = {
  /** Drive a transform with this value. */
  value: Animated.Value;
  /** Play a quick compress-and-settle. Safe to call repeatedly. */
  bump: () => void;
};

/** A one-shot tactile bump for confirmations (a check landing, a count changing). */
export function useBump(): Bump {
  const reducedMotion = useReducedMotion();
  const [value] = useState(() => new Animated.Value(1));

  const bump = useCallback(() => {
    if (reducedMotion) {
      return;
    }

    value.setValue(1);
    Animated.sequence([
      Animated.timing(value, {
        toValue: 0.9,
        duration: 80,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(value, {
        toValue: 1,
        speed: 22,
        bounciness: 8,
        useNativeDriver: true,
      }),
    ]).start();
  }, [reducedMotion, value]);

  return { value, bump };
}
