import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, type ViewStyle } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { usePressScale } from '@/shared/hooks/useMotion';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  style,
}: ButtonProps) {
  const { colors, glass } = useAppTheme();
  const styles = useStyles(makeStyles);
  const press = usePressScale(0.97);
  const isDisabled = disabled || loading;

  const backgroundByVariant: Record<ButtonVariant, string> = {
    primary: colors.inverse,
    secondary: colors.surfaceAlt,
    danger: colors.dangerSoft,
    ghost: 'transparent',
  };

  const borderByVariant: Record<ButtonVariant, string> = {
    primary: 'transparent',
    secondary: glass.border,
    danger: 'transparent',
    ghost: 'transparent',
  };

  const labelByVariant: Record<ButtonVariant, string> = {
    primary: colors.onInverse,
    secondary: colors.text,
    danger: colors.danger,
    ghost: colors.textMuted,
  };

  return (
    <Animated.View style={[press.animatedStyle, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        disabled={isDisabled}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={[
          styles.base,
          {
            backgroundColor: backgroundByVariant[variant],
            borderColor: borderByVariant[variant],
          },
          isDisabled && styles.disabled,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={labelByVariant[variant]} />
        ) : (
          <Text style={[styles.label, { color: labelByVariant[variant] }]}>{label}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

const makeStyles = (_theme: AppTheme) =>
  StyleSheet.create({
    base: {
      alignSelf: 'stretch',
      minHeight: layout.touchTarget + 4,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    disabled: {
      opacity: 0.5,
    },
    label: {
      ...typography.button,
    },
  });
