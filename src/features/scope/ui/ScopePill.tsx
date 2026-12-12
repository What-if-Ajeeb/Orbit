import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { radius, spacing } from '@/shared/theme/theme';

type ScopePillProps = {
  /** Human label of the current scope, already formatted for display. */
  label: string;
  kind?: 'everything' | 'set' | 'channel';
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
};

const KIND_ICONS = {
  everything: 'globe-outline',
  set: 'albums-outline',
  channel: 'chatbubbles-outline',
} as const;

/**
 * The current Sets/Scope selection as one compact pill. It is the only visible
 * state; the chevron and the accessibility label both say it opens a picker.
 */
export function ScopePill({ label, kind = 'everything', onPress, style }: ScopePillProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Scope: ${label}, change`}
      accessibilityHint="Opens the scope picker"
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed, style]}
    >
      <Ionicons name={KIND_ICONS[kind]} size={14} color={colors.accent} />
      <AppText numberOfLines={1} variant="caption" style={styles.label}>
        {label}
      </AppText>
      <Ionicons name="chevron-down" size={13} color={colors.textFaint} />
    </Pressable>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    pill: {
      minHeight: 44,
      maxWidth: '100%',
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: spacing.sm + 2,
    },
    label: {
      flexShrink: 1,
      color: colors.text,
      fontWeight: '600',
    },
    pressed: {
      opacity: 0.7,
    },
  });
