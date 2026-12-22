import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Stop } from 'react-native-svg';

import { Brand } from '@/shared/ui/Brand';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';

/**
 * The welcome hero: the ORBIT mark at the centre of a quiet orbit system with
 * one coral planet. Everything is vector so it stays crisp on every screen.
 */
export function OrbitHero() {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.hero}
    >
      <View style={styles.heroGlow} />
      <Svg height="100%" style={StyleSheet.absoluteFill} viewBox="0 0 320 240" width="100%">
        <Defs>
          <LinearGradient id="orbit-planet" x1="0" x2="1" y1="0" y2="1">
            <Stop offset="0" stopColor={colors.accent} />
            <Stop offset="1" stopColor={colors.accentStrong} />
          </LinearGradient>
        </Defs>

        <Ellipse
          cx="160"
          cy="120"
          rx="132"
          ry="46"
          stroke={colors.accent}
          strokeOpacity={0.28}
          strokeWidth={1.2}
          transform="rotate(-16 160 120)"
        />
        <Ellipse
          cx="160"
          cy="120"
          rx="102"
          ry="34"
          stroke={colors.border}
          strokeWidth={1}
          transform="rotate(-16 160 120)"
        />

        <Circle cx="277" cy="72" fill="url(#orbit-planet)" r="8" />
        <Circle
          cx="277"
          cy="72"
          r="14"
          stroke={colors.accent}
          strokeOpacity={0.24}
          strokeWidth={1}
        />
        <Circle cx="42" cy="164" fill={colors.accent} opacity={0.55} r="3" />
        <Circle cx="266" cy="178" fill={colors.textFaint} opacity={0.45} r="2.5" />
        <Circle cx="62" cy="56" fill={colors.textFaint} opacity={0.35} r="2" />
      </Svg>

      <View style={styles.brand}>
        <Brand size={104} />
      </View>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    hero: {
      alignItems: 'center',
      alignSelf: 'center',
      aspectRatio: 320 / 240,
      justifyContent: 'center',
      maxWidth: 340,
      width: '100%',
    },
    heroGlow: {
      backgroundColor: colors.accentSoft,
      borderRadius: 100,
      height: 200,
      position: 'absolute',
      width: 200,
    },
    brand: {
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
