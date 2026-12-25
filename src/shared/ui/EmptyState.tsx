import Ionicons from '@expo/vector-icons/Ionicons';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/shared/ui/Button';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance } from '@/shared/hooks/useMotion';
import { layout, spacing, typography } from '@/shared/theme/theme';

type EmptyStateProps = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** Friendly "nothing here yet" block with an optional single call-to-action. */
export function EmptyState({ icon, title, message, actionLabel, onAction }: EmptyStateProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const entrance = useEntrance({ offsetY: 10, duration: 240 });

  return (
    <Animated.View style={[styles.wrap, entrance]}>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.iconWrap}
      >
        <Ionicons name={icon} size={26} color={colors.textMuted} />
      </View>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Text style={styles.message}>{message}</Text>
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} variant="secondary" style={styles.action} />
      ) : null}
    </Animated.View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    wrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.xl * 1.25,
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
    },
    iconWrap: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surfaceAlt,
      marginBottom: spacing.xs,
    },
    title: {
      color: colors.text,
      ...typography.section,
      textAlign: 'center',
    },
    message: {
      color: colors.textMuted,
      ...typography.bodySmall,
      textAlign: 'center',
      maxWidth: 290,
    },
    action: {
      marginTop: spacing.md,
      minHeight: layout.touchTarget,
      paddingHorizontal: spacing.xl,
    },
  });
