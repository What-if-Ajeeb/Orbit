import { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, useColorScheme, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { useOptionalAppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { darkColors, lightColors } from '@/shared/theme/theme';

type Props = {
  /** Increment to replay the local heart burst. Zero means no burst. */
  trigger: number;
  size?: number;
};

const HEARTS = [
  { delay: 0, dx: -10, left: 0.22 },
  { delay: 120, dx: 0, left: 0.5 },
  { delay: 240, dx: 10, left: 0.78 },
] as const;

const styles = StyleSheet.create({
  heart: {
    position: 'absolute',
  },
  glyph: {
    fontWeight: '700',
    textAlign: 'center',
  },
});

/**
 * Decorative hearts for local petting feedback. No AI, storage, XP or bond is
 * involved; screen readers hear the separate command/action announcement.
 */
export const BuddyHearts = memo(function BuddyHearts({ trigger, size = 220 }: Props) {
  const theme = useOptionalAppTheme();
  const systemScheme = useColorScheme();
  const colors = theme?.colors ?? (systemScheme === 'light' ? lightColors : darkColors);
  const reducedMotion = useReducedMotion();
  const animated = useRef(
    HEARTS.map(() => ({
      opacity: new Animated.Value(0),
      translateY: new Animated.Value(0),
    }))
  ).current;

  useEffect(() => {
    if (trigger <= 0 || reducedMotion) return;

    animated.forEach(({ opacity, translateY }) => {
      opacity.setValue(0);
      translateY.setValue(0);
    });

    const burst = Animated.parallel(
      HEARTS.map((heart, index) => {
        const values = animated[index];
        if (!values) return Animated.delay(0);
        return Animated.sequence([
          Animated.delay(heart.delay),
          Animated.parallel([
            Animated.timing(values.opacity, {
              toValue: 1,
              duration: 180,
              useNativeDriver: true,
            }),
            Animated.timing(values.translateY, {
              toValue: -Math.max(24, size * 0.22),
              duration: 900,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
          ]),
          Animated.timing(values.opacity, {
            toValue: 0,
            duration: 220,
            useNativeDriver: true,
          }),
        ]);
      })
    );

    burst.start();
    return () => burst.stop();
  }, [animated, reducedMotion, size, trigger]);

  if (trigger <= 0 || reducedMotion) {
    return null;
  }

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      testID="buddy-hearts"
    >
      {HEARTS.map((heart, index) => {
        const values = animated[index];
        if (!values) return null;
        return (
          <Animated.View
            key={heart.left}
            style={[
              styles.heart,
              {
                left: size * heart.left,
                opacity: values.opacity,
                top: size * 0.34,
                transform: [{ translateX: heart.dx }, { translateY: values.translateY }],
              },
            ]}
          >
            <AppText
              allowFontScaling
              maxFontSizeMultiplier={1.3}
              style={[styles.glyph, { color: colors.accent, fontSize: Math.max(14, size * 0.12) }]}
            >
              ♥
            </AppText>
          </Animated.View>
        );
      })}
    </View>
  );
});
