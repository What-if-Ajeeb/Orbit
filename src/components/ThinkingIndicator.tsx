import { useEffect, useMemo } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { useStyles, type AppTheme } from '@/context/theme';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { radius, spacing } from '@/theme';

type ThinkingIndicatorProps = {
  label?: string;
};

const DOT_COUNT = 3;

/** One quiet, inline busy state. No card, no spinner, no duplicate indicators. */
export function ThinkingIndicator({ label = 'Thinking...' }: ThinkingIndicatorProps) {
  const styles = useStyles(makeStyles);
  const reducedMotion = useReducedMotion();
  const dots = useMemo(
    () => Array.from({ length: DOT_COUNT }, () => new Animated.Value(0.4)),
    []
  );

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
      accessibilityRole="text"
      style={styles.row}
      testID="thinking-indicator"
    >
      <View style={styles.dots}>
        {dots.map((value, index) => (
          <Animated.View key={index} style={[styles.dot, { opacity: value }]} />
        ))}
      </View>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.sm,
      paddingVertical: 2,
    },
    dots: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 5,
    },
    dot: {
      backgroundColor: colors.accent,
      borderRadius: radius.pill,
      height: 6,
      width: 6,
    },
    label: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
  });
