import Ionicons from '@expo/vector-icons/Ionicons';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/shared/ui/Button';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance } from '@/shared/hooks/useMotion';
import { fonts, layout, spacing, typography } from '@/shared/theme/theme';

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
        style={styles.iconRing}
      >
        <View style={styles.iconWrap}>
          <Ionicons name={icon} size={28} color={colors.accent} />
        </View>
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
    iconRing: {
      width: 76,
      height: 76,
      borderRadius: 38,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: spacing.xs,
    },
    iconWrap: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accentSoft,
    },
    title: {
      color: colors.text,
      fontFamily: fonts.serif,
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
