import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/context/theme';
import { palette } from '@/theme';

export type VoiceOrbPhase = 'idle' | 'listening' | 'processing' | 'speaking' | 'error';

type VoiceOrbProps = {
  phase: VoiceOrbPhase;
};

/** Coral orb with a simple waveform — Talk it through style. */
export function VoiceOrb({ phase }: VoiceOrbProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (phase === 'listening' || phase === 'speaking') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, {
            toValue: 1.08,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulse, {
            toValue: 1,
            duration: 700,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }

    pulse.setValue(1);
    return undefined;
  }, [phase, pulse]);

  const orbColor =
    phase === 'error' ? colors.danger : phase === 'processing' ? colors.textMuted : palette.coral;

  return (
    <Animated.View style={[styles.wrap, { transform: [{ scale: pulse }] }]}>
      <View style={[styles.orb, { backgroundColor: orbColor }]}>
        <View style={styles.waveRow}>
          <View style={[styles.waveLine, styles.waveLeft]} />
          <View style={styles.waveMid}>
            <View style={[styles.bump, styles.bump1]} />
            <View style={[styles.bump, styles.bump2]} />
            <View style={[styles.bump, styles.bump3]} />
            <View style={[styles.bump, styles.bump2]} />
            <View style={[styles.bump, styles.bump1]} />
          </View>
          <View style={[styles.waveLine, styles.waveRight]} />
        </View>
      </View>
    </Animated.View>
  );
}

const makeStyles = (_theme: AppTheme) =>
  StyleSheet.create({
    wrap: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    orb: {
      width: 88,
      height: 88,
      borderRadius: 44,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    waveRow: {
      flexDirection: 'row',
      alignItems: 'center',
      width: '120%',
    },
    waveLine: {
      height: 2,
      backgroundColor: '#FFFFFF',
      flex: 1,
    },
    waveLeft: {
      marginRight: 2,
    },
    waveRight: {
      marginLeft: 2,
    },
    waveMid: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      height: 28,
    },
    bump: {
      width: 3,
      borderRadius: 2,
      backgroundColor: '#FFFFFF',
    },
    bump1: { height: 10 },
    bump2: { height: 18 },
    bump3: { height: 26 },
  });
