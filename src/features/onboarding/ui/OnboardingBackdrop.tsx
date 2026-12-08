import { StyleSheet, View } from 'react-native';

import { useStyles, type AppTheme } from '@/shared/theme/context';

/** Soft ambient shapes behind the onboarding story. Decorative only. */
export function OnboardingBackdrop() {
  const styles = useStyles(makeStyles);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
    >
      <View style={styles.topGlow} />
      <View style={styles.bottomGlow} />
      <View style={styles.orbitRing} />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    topGlow: {
      position: 'absolute',
      top: -150,
      right: -120,
      width: 360,
      height: 360,
      borderRadius: 180,
      backgroundColor: colors.accentSoft,
    },
    bottomGlow: {
      position: 'absolute',
      bottom: -180,
      left: -160,
      width: 420,
      height: 420,
      borderRadius: 210,
      backgroundColor: colors.surfaceAlt,
      opacity: 0.7,
    },
    orbitRing: {
      position: 'absolute',
      top: -260,
      right: -280,
      width: 620,
      height: 620,
      borderRadius: 310,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
  });
