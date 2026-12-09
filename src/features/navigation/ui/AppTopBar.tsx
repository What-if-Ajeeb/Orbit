import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { Brand } from '@/shared/ui/Brand';
import { typography } from '@/shared/theme/theme';

type RootProps = {
  variant: 'root';
  onMenu: () => void;
  onLogoPress?: () => void;
  onAccount: () => void;
  initials?: string;
  /** Adds the translucent surface + hairline once content scrolls under it. */
  elevated?: boolean;
};

type DetailProps = {
  variant: 'detail';
  onBack: () => void;
  title: string;
  statusLabel?: string;
  statusColor?: string;
  onOpenDetails?: () => void;
  onMore: () => void;
  /** Shows a coral dot on the overflow button while work is running. */
  runningCount?: number;
  elevated?: boolean;
};

export type AppTopBarProps = RootProps | DetailProps;

/**
 * The single app top bar. Root screens get menu / Orbit mark / account;
 * detail screens get back / title pill with status / overflow.
 */
export function AppTopBar(props: AppTopBarProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const elevated = props.elevated === true;

  return (
    <View
      style={[
        styles.bar,
        { paddingTop: insets.top + 6 },
        elevated && styles.barElevated,
      ]}
    >
      {props.variant === 'root' ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open menu"
            hitSlop={4}
            onPress={props.onMenu}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Ionicons name="menu" size={22} color={colors.text} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Orbit home"
            hitSlop={4}
            onPress={props.onLogoPress}
            style={({ pressed }) => [styles.logoButton, pressed && styles.pressed]}
          >
            <Brand size={26} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Account"
            hitSlop={4}
            onPress={props.onAccount}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{props.initials || 'O'}</Text>
            </View>
          </Pressable>
        </>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={4}
            onPress={props.onBack}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Ionicons name="chevron-back" size={24} color={colors.text} />
          </Pressable>

          <Pressable
            accessibilityRole={props.onOpenDetails ? 'button' : undefined}
            accessibilityLabel={`${props.title}${props.statusLabel ? `, ${props.statusLabel}` : ''}${props.onOpenDetails ? '. Open details' : ''}`}
            disabled={!props.onOpenDetails}
            onPress={props.onOpenDetails}
            style={({ pressed }) => [styles.titlePill, pressed && styles.pressed]}
          >
            <Text numberOfLines={1} style={styles.title}>
              {props.title}
            </Text>
            {props.statusLabel ? (
              <View style={styles.statusRow}>
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[styles.statusDot, { backgroundColor: props.statusColor ?? colors.textMuted }]}
                />
                <Text numberOfLines={1} style={styles.statusText}>
                  {props.statusLabel}
                </Text>
              </View>
            ) : null}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              props.runningCount
                ? `More options, ${props.runningCount} task${props.runningCount === 1 ? '' : 's'} running`
                : 'More options'
            }
            hitSlop={4}
            onPress={props.onMore}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
            {props.runningCount ? <View style={styles.runningDot} /> : null}
          </Pressable>
        </>
      )}
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 52,
      paddingHorizontal: 8,
      paddingBottom: 6,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: 'transparent',
      backgroundColor: 'transparent',
    },
    barElevated: {
      backgroundColor: colors.background,
      borderBottomColor: colors.border,
    },
    iconButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    logoButton: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
    },
    titlePill: {
      flex: 1,
      gap: 1,
      borderRadius: 14,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    title: {
      ...typography.bodySmall,
      color: colors.text,
      fontWeight: '600',
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    statusDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    statusText: {
      ...typography.caption,
      color: colors.textMuted,
    },
    avatar: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    avatarText: {
      ...typography.caption,
      color: colors.onInverse,
      fontWeight: '700',
    },
    runningDot: {
      position: 'absolute',
      top: 9,
      right: 9,
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: colors.accent,
    },
    pressed: {
      opacity: 0.7,
    },
  });
