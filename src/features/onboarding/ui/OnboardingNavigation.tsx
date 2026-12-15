import { ChevronLeft } from 'lucide-react-native';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { Button } from '@/shared/ui/Button';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { usePressScale } from '@/shared/hooks/useMotion';
import { radius, spacing } from '@/shared/theme/theme';

type OnboardingNavigationProps = {
  showBack: boolean;
  primaryLabel: string;
  busy?: boolean;
  onBack: () => void;
  onPrimary: () => void;
};

/** Fixed bottom controls so the primary action never moves between pages. */
export function OnboardingNavigation({
  showBack,
  primaryLabel,
  busy = false,
  onBack,
  onPrimary,
}: OnboardingNavigationProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const press = usePressScale(0.97);

  return (
    <View style={styles.row}>
      {showBack ? (
        <Animated.View style={[styles.backSlot, press.animatedStyle]}>
          <Pressable
            accessibilityLabel="Go back"
            accessibilityRole="button"
            disabled={busy}
            hitSlop={8}
            onPress={onBack}
            onPressIn={press.onPressIn}
            onPressOut={press.onPressOut}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          >
            <ChevronLeft size={18} color={colors.textMuted} strokeWidth={2} />
            <AppText style={styles.backText}>Back</AppText>
          </Pressable>
        </Animated.View>
      ) : null}

      <Button
        label={primaryLabel}
        loading={busy}
        onPress={onPrimary}
        style={styles.primary}
      />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      width: '100%',
    },
    backSlot: {
      width: 88,
    },
    back: {
      alignItems: 'center',
      borderRadius: radius.pill,
      flexDirection: 'row',
      gap: 2,
      justifyContent: 'center',
      minHeight: 48,
      paddingHorizontal: spacing.xs,
    },
    backText: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
    primary: {
      flex: 1,
    },
    pressed: {
      opacity: 0.65,
    },
  });
