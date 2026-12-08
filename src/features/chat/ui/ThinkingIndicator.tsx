import { useEffect, useMemo } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/shared/ui/Brand';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { radius } from '@/shared/theme/theme';

type ThinkingIndicatorProps = {
  label?: string;
  /** Latest real tool/status line; never a fabricated progress value. */
  status?: string;
};

const DOT_COUNT = 3;

/** One quiet, inline busy state. No card, no spinner, no duplicate indicators. */
export function ThinkingIndicator({ label = 'Thinking...', status }: ThinkingIndicatorProps) {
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
      accessibilityLiveRegion="polite"
      accessibilityRole="text"
      style={styles.container}
      testID="thinking-indicator"
    >
      <View style={styles.header}>
        <Brand size={20} />
        <Text style={styles.name}>ORBIT</Text>
        <View style={styles.dots}>
          {dots.map((value, index) => (
            <Animated.View key={index} style={[styles.dot, { opacity: value }]} />
          ))}
        </View>
        <Text style={styles.label}>{label}</Text>
      </View>
      {status ? (
        <Text numberOfLines={2} style={styles.status}>
          {status}
        </Text>
      ) : null}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    container: {
      gap: 2,
      paddingVertical: 2,
    },
    header: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 6,
    },
    name: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.4,
    },
    dots: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 4,
      marginLeft: 2,
    },
    dot: {
      backgroundColor: colors.accent,
      borderRadius: radius.pill,
      height: 5,
      width: 5,
    },
    label: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    status: {
      color: colors.textFaint,
      fontSize: 11,
      lineHeight: 15,
      paddingLeft: 26,
    },
  });
