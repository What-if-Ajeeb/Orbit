import { memo, useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { radius } from '@/shared/theme/theme';
import { Brand } from '@/shared/ui/Brand';

type VoiceOrbProps = {
  level: number;
  active: boolean;
  speaking?: boolean;
};

/** Calm Orbit mark with a level-following glow. */
export const VoiceOrb = memo(function VoiceOrb({
  level,
  active,
  speaking = false,
}: VoiceOrbProps) {
  const styles = useStyles(makeStyles);
  const reducedMotion = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));
  const [audio] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(audio, {
      toValue: Math.max(0, Math.min(1, level)),
      duration: 80,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [audio, level]);

  useEffect(() => {
    if (!active || reducedMotion) {
      pulse.setValue(1);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: speaking ? 1.08 : 1.04,
          duration: 1_100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1_100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );

    loop.start();
    return () => loop.stop();
  }, [active, pulse, reducedMotion, speaking]);

  const glowScale = audio.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] });
  const glowOpacity = audio.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.52] });

  return (
    <View style={styles.wrap} testID="voice-orb">
      <Animated.View
        pointerEvents="none"
        style={[styles.glow, { opacity: glowOpacity, transform: [{ scale: glowScale }] }]}
      />
      <Animated.View style={[styles.mark, { transform: [{ scale: pulse }] }]}>
        <Brand size={64} />
      </Animated.View>
    </View>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    wrap: {
      alignItems: 'center',
      height: 180,
      justifyContent: 'center',
      width: 180,
    },
    glow: {
      backgroundColor: colors.accentSoft,
      borderRadius: radius.pill,
      height: 150,
      position: 'absolute',
      width: 150,
    },
    mark: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      height: 128,
      justifyContent: 'center',
      width: 128,
    },
  });
