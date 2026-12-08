import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance } from '@/shared/hooks/useMotion';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

type FormMessageProps = {
  message: string | null;
  /** Optional inline action, for example a retry button. */
  action?: ReactNode;
  /** When provided, the banner shows a close button and can be dismissed. */
  onDismiss?: () => void;
};

export function FormError({ message, action, onDismiss }: FormMessageProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const entrance = useEntrance({ offsetY: -4, duration: 160 });

  if (!message) {
    return null;
  }

  return (
    <Animated.View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.banner, entrance]}
    >
      <Ionicons name="alert-circle" size={18} color={colors.danger} style={styles.icon} />
      <Text style={styles.text}>{message}</Text>
      {action ? <View style={styles.action}>{action}</View> : null}
      {onDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss message"
          hitSlop={12}
          onPress={onDismiss}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Ionicons name="close" size={18} color={colors.danger} />
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: `${colors.danger}40`,
      borderRadius: radius.md,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    icon: {
      flexShrink: 0,
    },
    text: {
      flex: 1,
      color: colors.danger,
      ...typography.bodySmall,
    },
    action: {
      flexShrink: 0,
    },
    close: {
      width: layout.iconButton,
      height: layout.iconButton,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
    },
    pressed: {
      opacity: 0.7,
    },
  });
