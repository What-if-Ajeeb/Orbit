import Ionicons from '@expo/vector-icons/Ionicons';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { AppText } from '@/shared/ui/AppText';
import { radius, spacing } from '@/shared/theme/theme';

export type ContextChipData = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress?: () => void;
};

/**
 * One small chip naming the task/channel/project a run belongs to. The caller
 * decides priority and hides it when there is no real data.
 */
export const ContextChip = memo(function ContextChip({ chip }: { chip: ContextChipData }) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  const content = (
    <>
      <Ionicons name={chip.icon} size={12} color={colors.textMuted} />
      <AppText numberOfLines={1} style={styles.label} variant="caption" tone="muted">
        {chip.label}
      </AppText>
    </>
  );

  if (!chip.onPress) {
    return <View style={styles.row}>{content}</View>;
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${chip.label}`}
      hitSlop={6}
      onPress={chip.onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
});

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    row: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 28,
      maxWidth: '85%',
      marginBottom: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
    },
    label: {
      flexShrink: 1,
    },
    pressed: {
      opacity: 0.7,
    },
  });
