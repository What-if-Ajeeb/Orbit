import { StyleSheet, View } from 'react-native';

import { useStyles, type AppTheme } from '@/shared/theme/context';

type OnboardingProgressProps = {
  current: number;
  total: number;
};

/** One equal segment per step: past steps are muted, the current one is full coral. */
export function OnboardingProgress({ current, total }: OnboardingProgressProps) {
  const styles = useStyles(makeStyles);

  return (
    <View
      accessibilityLabel="Onboarding progress"
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 1, max: total, now: current }}
      style={styles.row}
    >
      {Array.from({ length: total }, (_, index) => {
        const step = index + 1;

        return (
          <View
            key={step}
            style={[
              styles.segment,
              step < current && styles.complete,
              step === current && styles.current,
            ]}
          />
        );
      })}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: 6,
      width: '100%',
    },
    segment: {
      flex: 1,
      height: 3,
      borderRadius: 2,
      backgroundColor: colors.border,
    },
    complete: {
      backgroundColor: colors.accent,
      opacity: 0.42,
    },
    current: {
      backgroundColor: colors.accent,
      opacity: 1,
    },
  });
