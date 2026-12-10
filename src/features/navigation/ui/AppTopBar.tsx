import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { Brand } from '@/shared/ui/Brand';
import { usePulse } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { withAlpha } from '@/shared/utils/color';
import { typography } from '@/shared/theme/theme';

/** Base row height, without the safe-area inset or vertical padding. */
export const APP_TOP_BAR_BASE_HEIGHT = 52;

/** Total height a floating root bar occupies; screens pad their scroll content by this. */
export function appTopBarHeight(insetsTop: number): number {
  return insetsTop + 6 + APP_TOP_BAR_BASE_HEIGHT + 6;
}

/** What the current work state is, for the pill's wording and emblem. */
export type TopBarState = 'idle' | 'working' | 'needs' | 'ready';

export type TopBarContext = {
  title: string;
  subtitle?: string;
  state?: TopBarState;
  /** Drives the emblem animation while real work is running. */
  busy?: boolean;
};

type RootProps = {
  variant: 'root';
  onMenu: () => void;
  onLogoPress?: () => void;
  onAccount: () => void;
  initials?: string;
  /** Adds the translucent surface + hairline once content scrolls under it. */
  elevated?: boolean;
  /** Lets content scroll underneath (position absolute; pad the content). */
  floating?: boolean;
  /** What the middle pill says about the current work. */
  context?: TopBarContext;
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
 * The single app top bar. Root screens get menu / dynamic Orbit pill / account;
 * detail screens get back / title pill with status / overflow.
 */
export function AppTopBar(props: AppTopBarProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const elevated = props.elevated === true;
  const busy = props.variant === 'root' && props.context?.busy === true;
  const state: TopBarState =
    props.variant === 'root' ? props.context?.state ?? (busy ? 'working' : 'idle') : 'idle';
  const needsPulse = usePulse(state === 'needs', 0.55, 1, 1600);
  const stateColor =
    state === 'working'
      ? colors.blue
      : state === 'needs'
        ? colors.warning
        : state === 'ready'
          ? colors.success
          : colors.textMuted;
  const [spin] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (state !== 'working' || reducedMotion) {
      spin.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 2400,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );

    loop.start();

    return () => loop.stop();
  }, [reducedMotion, spin, state]);

  const rotation = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <View
      style={[
        styles.bar,
        { paddingTop: insets.top + 6 },
        props.variant === 'root' && props.floating && styles.barFloating,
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
            style={({ pressed }) => [
              styles.pill,
              elevated && styles.pillCompact,
              pressed && styles.pressed,
            ]}
          >
            <Animated.View
              style={[
                styles.emblem,
                state === 'needs' && { opacity: needsPulse },
                state === 'ready' && styles.emblemReady,
              ]}
            >
              <Animated.View style={{ transform: [{ rotate: rotation }] }}>
                <Brand size={18} />
              </Animated.View>
              {state === 'ready' ? (
                <View style={styles.emblemCheck}>
                  <Ionicons name="checkmark" size={11} color={colors.success} />
                </View>
              ) : null}
            </Animated.View>
            <View style={styles.pillMeta}>
              <Text numberOfLines={1} style={styles.pillTitle}>
                {props.context?.title ?? 'Orbit'}
              </Text>
              {props.context?.subtitle ? (
                <View style={styles.pillSubRow}>
                  <View style={[styles.stateDot, { backgroundColor: stateColor }]} />
                  <Text numberOfLines={1} style={styles.pillSub}>
                    {props.context.subtitle}
                  </Text>
                </View>
              ) : null}
            </View>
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
      justifyContent: 'space-between',
      gap: 6,
      minHeight: APP_TOP_BAR_BASE_HEIGHT,
      paddingHorizontal: 8,
      paddingBottom: 6,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: 'transparent',
      backgroundColor: 'transparent',
    },
    barFloating: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 30,
      elevation: 30,
    },
    barElevated: {
      // Translucent so content reads through while scrolling (no blur dependency).
      backgroundColor: withAlpha(colors.background, 0.92),
      borderBottomColor: colors.border,
    },
    iconButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    pill: {
      flex: 1,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      minHeight: 44,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 22,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    emblem: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accentSoft,
    },
    emblemReady: {
      backgroundColor: colors.successSoft,
    },
    emblemCheck: {
      position: 'absolute',
      right: -1,
      bottom: -1,
      width: 14,
      height: 14,
      borderRadius: 7,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    pillCompact: {
      minHeight: 40,
    },
    pillSubRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    stateDot: {
      width: 5,
      height: 5,
      borderRadius: 3,
    },
    pillMeta: {
      flex: 1,
      minWidth: 0,
    },
    pillTitle: {
      ...typography.caption,
      color: colors.text,
      fontWeight: '600',
    },
    pillSub: {
      ...typography.caption,
      fontSize: 10,
      color: colors.textMuted,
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
