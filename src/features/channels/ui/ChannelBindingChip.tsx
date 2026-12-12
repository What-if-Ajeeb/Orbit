import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { layout, radius, spacing } from '@/shared/theme/theme';

import type { ChannelBinding } from '@/features/channels/ui/channelBinding';

type ChannelBindingChipProps = {
  binding: ChannelBinding | null;
  /** `header` matches the compact chip used in the channel chat header. */
  size?: 'small' | 'header';
  onPress?: () => void;
  pressHint?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * The one binding mark for a channel: agent, plugin or MCP server name with its
 * icon. Renders nothing for an unbound channel so callers never need a guard.
 */
export function ChannelBindingChip({
  binding,
  size = 'small',
  onPress,
  pressHint,
  style,
}: ChannelBindingChipProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);

  if (!binding) {
    return null;
  }

  const label = `Connected to ${binding.name}`;
  const compact = size === 'header';
  const pill = (
    <View style={[styles.pill, compact && styles.pillHeader, style]}>
      <Ionicons
        name={binding.icon}
        size={compact ? 11 : 12}
        color={colors.accent}
      />
      <AppText
        variant="caption"
        tone="accent"
        numberOfLines={1}
        style={[styles.label, compact && styles.labelHeader]}
      >
        {binding.name}
      </AppText>
    </View>
  );

  if (!onPress) {
    return (
      <View accessibilityRole="text" accessibilityLabel={label}>
        {pill}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={pressHint}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.pressable, pressed && styles.pressed]}
    >
      {pill}
    </Pressable>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 4,
      maxWidth: '100%',
      minHeight: 22,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: `${colors.accent}44`,
      backgroundColor: colors.accentSoft,
      paddingHorizontal: spacing.xs,
      paddingVertical: 2,
    },
    pillHeader: {
      minHeight: 24,
      paddingHorizontal: spacing.xs,
    },
    label: {
      flexShrink: 1,
      fontWeight: '600',
    },
    labelHeader: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '700',
    },
    pressable: {
      minHeight: layout.touchTarget,
      justifyContent: 'center',
    },
    pressed: {
      opacity: 0.72,
    },
  });
