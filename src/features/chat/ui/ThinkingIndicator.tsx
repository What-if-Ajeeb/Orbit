import { useEffect, useMemo, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';
import { AppText } from '@/shared/ui/AppText';

type ThinkingIndicatorProps = {
  /** Friendly, human step text; shown only after the first few seconds. */
  label?: string;
};

const DOT_COUNT = 3;
const STEP_DELAY_MS = 3000;

/** One quiet, inline busy state. No card, spinner, logo or duplicate indicator. */
export function ThinkingIndicator({ label = 'Working on it…' }: ThinkingIndicatorProps) {
  const styles = useStyles(makeStyles);
  const reducedMotion = useReducedMotion();
  const [showStep, setShowStep] = useState(false);
  const dots = useMemo(
    () => Array.from({ length: DOT_COUNT }, () => new Animated.Value(0.4)),
    []
  );

  useEffect(() => {
    const timer = setTimeout(() => setShowStep(true), STEP_DELAY_MS);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      dots.forEach((value) => value.setValue(0.75));
      return;
    }

    const loops = dots.map((value, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 150),
          Animated.timing(value, { toValue: 1, duration: 360, useNativeDriver: false }),
          Animated.timing(value, { toValue: 0.4, duration: 360, useNativeDriver: false }),
        ])
      )
    );

    loops.forEach((loop) => loop.start());

    return () => {
      loops.forEach((loop) => loop.stop());
    };
  }, [dots, reducedMotion]);

  return (
    <View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      accessibilityRole="text"
      style={styles.container}
      testID="thinking-indicator"
    >
      <View style={styles.bubble}>
        {dots.map((value, index) => (
          <Animated.View key={index} style={[styles.dot, { opacity: value }]} />
        ))}
      </View>
      {showStep ? (
        <AppText style={styles.step} tone="faint" variant="caption">
          {label}
        </AppText>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      alignSelf: 'flex-start',
      gap: 4,
      paddingVertical: 2,
    },
    bubble: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.pill,
      flexDirection: 'row',
      gap: 4,
      height: 32,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      width: 58,
    },
    dot: {
      backgroundColor: colors.textMuted,
      borderRadius: radius.pill,
      height: 5,
      width: 5,
    },
    step: {
      paddingLeft: 2,
    },
  });
