import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';

/**
 * What a tool can do, in two plain levels:
 * - `read-only`: local reads only; nothing changes.
 * - `asks-first`: anything with an effect; the person approves before it runs.
 */
export type RiskBadgeLevel = 'read-only' | 'asks-first';

type RiskBadgeMeta = {
  label: string;
  spoken: string;
  icon: keyof typeof Ionicons.glyphMap;
};

const META: Record<RiskBadgeLevel, RiskBadgeMeta> = {
  'read-only': {
    label: 'Read-only',
    spoken: 'Read-only. This only looks at information; nothing changes.',
    icon: 'eye-outline',
  },
  'asks-first': {
    label: 'Asks first',
    spoken: 'Asks first. Nothing happens until you approve it.',
    icon: 'shield-checkmark-outline',
  },
};

type RiskBadgeProps = {
  level: RiskBadgeLevel;
  style?: StyleProp<ViewStyle>;
};

/**
 * Small risk label: icon + text, never color alone. Colors come from the
 * active theme so light and dark stay in parity.
 */
export function RiskBadge({ level, style }: RiskBadgeProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const meta = META[level];
  const isReadOnly = level === 'read-only';

  return (
    <View
      accessibilityRole="text"
      accessibilityLabel={meta.spoken}
      style={[styles.badge, isReadOnly ? styles.readOnly : styles.asksFirst, style]}
    >
      <Ionicons
        name={meta.icon}
        size={12}
        color={isReadOnly ? colors.textMuted : colors.warning}
      />
      <AppText variant="caption" tone={isReadOnly ? 'muted' : 'warning'} style={styles.label}>
        {meta.label}
      </AppText>
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    badge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 24,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: spacing.sm,
      paddingVertical: 2,
    },
    readOnly: {
      backgroundColor: colors.surfaceAlt,
      borderColor: colors.border,
    },
    asksFirst: {
      backgroundColor: colors.warningSoft,
      borderColor: `${colors.warning}44`,
    },
    label: {
      fontWeight: '600',
    },
  });
