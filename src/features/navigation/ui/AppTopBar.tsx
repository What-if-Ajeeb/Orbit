import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { Brand } from '@/shared/ui/Brand';
import { usePulse } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { withAlpha } from '@/shared/utils/color';
import { spacing } from '@/shared/theme/theme';

/** Base row height, without the safe-area inset or vertical padding. */
export const APP_TOP_BAR_BASE_HEIGHT = 52;

/** Total height a floating root bar occupies; screens pad their scroll content by this. */
export function appTopBarHeight(insetsTop: number): number {
  return insetsTop + 6 + APP_TOP_BAR_BASE_HEIGHT + 6;
}

/** What the current work state is, for the pill's wording and emblem. */
export type TopBarState = 'idle' | 'working' | 'needs' | 'ready' | 'error';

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
  /** Opens the section named by the expanded state pill. */
  onContextPress?: () => void;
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

type ConversationProps = {
  variant: 'conversation';
  leftAction: 'menu' | 'back';
  onLeftPress: () => void;
  icon: keyof typeof Ionicons.glyphMap;
  /** Renders text instead of the icon (for example "#"). */
  iconText?: string;
  title: string;
  subtitle?: string;
  state?: TopBarState;
  /** Coral for attention, neutral for background work. */
  dot?: 'attention' | 'running' | null;
  onPress: () => void;
  pillAccessibilityLabel?: string;
  onMore: () => void;
  moreLabel?: string;
  /** Overrides the left control's label; defaults to Open menu / Back. */
  leftLabel?: string;
  compact?: boolean;
  /** Tablet/landscape cap; defaults to 420. */
  pillMaxWidth?: number;
  elevated?: boolean;
};

export type AppTopBarProps = RootProps | DetailProps | ConversationProps;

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
    props.variant === 'root'
      ? props.context?.state ?? (busy ? 'working' : 'idle')
      : props.variant === 'conversation'
        ? props.state ?? 'idle'
        : 'idle';
  const contextVisible =
    props.variant === 'root' && state !== 'idle' && Boolean(props.context?.title);
  const onCenterPress =
    props.variant === 'root'
      ? contextVisible
        ? props.onContextPress
        : props.onLogoPress
      : undefined;
  const needsPulse = usePulse(state === 'needs', 0.55, 1, 1600);
  const stateColor =
    state === 'working'
      ? colors.blue
      : state === 'needs'
        ? colors.warning
        : state === 'ready'
          ? colors.success
          : state === 'error'
            ? colors.danger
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
      testID="app-top-bar"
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
            style={({ pressed }) => [styles.iconButton, styles.glass, pressed && styles.pressed]}
          >
            <Ionicons name="menu" size={22} color={colors.text} />
          </Pressable>

          <View style={styles.centerSlot}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                contextVisible
                  ? `${props.context?.title}${props.context?.subtitle ? `, ${props.context.subtitle}` : ''}`
                  : 'Orbit home'
              }
              accessibilityLiveRegion="polite"
              disabled={!onCenterPress}
              hitSlop={4}
              onPress={onCenterPress}
              style={({ pressed }) => [
                styles.centerControl,
                contextVisible ? styles.centerPill : styles.logoCircle,
                styles.glass,
                pressed && styles.pressed,
              ]}
            >
              <Animated.View
                style={[
                  contextVisible ? styles.emblem : styles.logoMark,
                  state === 'needs' && { opacity: needsPulse },
                  contextVisible && state === 'ready' && styles.emblemReady,
                ]}
              >
                <Animated.View style={{ transform: [{ rotate: rotation }] }}>
                  <Brand size={contextVisible ? 18 : 28} />
                </Animated.View>
                {contextVisible && state === 'ready' ? (
                  <View style={styles.emblemCheck}>
                    <Ionicons name="checkmark" size={11} color={colors.success} />
                  </View>
                ) : null}
              </Animated.View>
              {contextVisible ? (
                <View style={styles.pillMeta}>
                  <AppText numberOfLines={1} variant="caption" style={styles.pillTitle}>
                    {props.context?.title}
                  </AppText>
                  {props.context?.subtitle ? (
                    <View style={styles.pillSubRow}>
                      <View style={[styles.stateDot, { backgroundColor: stateColor }]} />
                      <AppText numberOfLines={1} variant="caption" style={styles.pillSub}>
                        {props.context.subtitle}
                      </AppText>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Account"
            hitSlop={4}
            onPress={props.onAccount}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          >
            <View testID="app-top-bar-avatar" style={[styles.avatar, styles.glass]}>
              <AppText variant="caption" style={styles.avatarText}>
                {props.initials || 'O'}
              </AppText>
            </View>
          </Pressable>
        </>
      ) : props.variant === 'conversation' ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              props.leftLabel ?? (props.leftAction === 'menu' ? 'Open menu' : 'Back')
            }
            hitSlop={4}
            onPress={props.onLeftPress}
            style={({ pressed }) => [styles.iconButton, styles.glass, pressed && styles.pressed]}
          >
            <Ionicons
              name={props.leftAction === 'menu' ? 'menu' : 'chevron-back'}
              size={props.leftAction === 'menu' ? 22 : 24}
              color={colors.text}
            />
          </Pressable>

          <View style={styles.centerSlot}>
            <Pressable
              accessibilityLabel={
                props.pillAccessibilityLabel ?? `Switch conversation: ${props.title}`
              }
              accessibilityLiveRegion="polite"
              accessibilityRole="button"
              onPress={props.onPress}
              style={({ pressed }) => [
                styles.conversationPill,
                { maxWidth: props.pillMaxWidth ?? 420 },
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.conversationIcon}>
                {props.iconText ? (
                  <AppText style={styles.conversationIconText} variant="bodySmall">
                    {props.iconText}
                  </AppText>
                ) : (
                  <Ionicons name={props.icon} size={18} color={colors.accent} />
                )}
              </View>
              <View style={styles.pillMeta}>
                <AppText numberOfLines={1} style={styles.pillTitle} variant="bodySmall">
                  {props.title}
                </AppText>
                {!props.compact && props.subtitle ? (
                  <View style={styles.pillSubRow}>
                    {state !== 'idle' ? (
                      <View style={[styles.stateDot, { backgroundColor: stateColor }]} />
                    ) : null}
                    <AppText numberOfLines={1} style={styles.pillSub}>
                      {props.subtitle}
                    </AppText>
                  </View>
                ) : null}
              </View>
              <Ionicons name="chevron-down" size={14} color={colors.textFaint} />
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={props.moreLabel ?? 'More chat options'}
            hitSlop={4}
            onPress={props.onMore}
            style={({ pressed }) => [styles.iconButton, styles.glass, pressed && styles.pressed]}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.text} />
            {props.dot ? (
              <View
                style={[
                  styles.conversationDot,
                  props.dot === 'attention' ? styles.dotAttention : styles.dotRunning,
                ]}
                testID={
                  props.dot === 'attention'
                    ? 'conversation-dot-attention'
                    : 'conversation-dot-running'
                }
              />
            ) : null}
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
            <AppText numberOfLines={1} variant="bodySmall" style={styles.title}>
              {props.title}
            </AppText>
            {props.statusLabel ? (
              <View style={styles.statusRow}>
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[styles.statusDot, { backgroundColor: props.statusColor ?? colors.textMuted }]}
                />
                <AppText numberOfLines={1} variant="caption" style={styles.statusText}>
                  {props.statusLabel}
                </AppText>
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
      paddingHorizontal: spacing.md,
      paddingBottom: 6,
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
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    iconButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    centerSlot: {
      alignItems: 'center',
      flex: 1,
      minWidth: 0,
    },
    centerControl: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 8,
      maxWidth: 220,
      minHeight: 44,
      minWidth: 0,
    },
    centerPill: {
      borderRadius: 22,
      paddingHorizontal: 8,
      paddingVertical: 5,
    },
    logoCircle: {
      alignItems: 'center',
      borderRadius: 26,
      height: 52,
      justifyContent: 'center',
      width: 52,
    },
    logoMark: {
      alignItems: 'center',
      height: 28,
      justifyContent: 'center',
      width: 28,
    },
    glass: {
      backgroundColor: withAlpha(colors.surface, 0.72),
      borderColor: colors.border,
      borderWidth: StyleSheet.hairlineWidth,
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
      color: colors.text,
      fontWeight: '600',
    },
    pillSub: {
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
      color: colors.textMuted,
    },
    avatar: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      color: colors.text,
      fontWeight: '700',
      textTransform: 'capitalize',
    },
    conversationPill: {
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 26,
      borderWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      flexShrink: 1,
      gap: 8,
      minHeight: 52,
      minWidth: 0,
      paddingHorizontal: 8,
    },
    conversationIcon: {
      alignItems: 'center',
      backgroundColor: colors.accentSoft,
      borderRadius: 18,
      height: 36,
      justifyContent: 'center',
      width: 36,
    },
    conversationIconText: {
      color: colors.accent,
      fontWeight: '700',
    },
    conversationDot: {
      borderRadius: 4,
      height: 7,
      position: 'absolute',
      right: 9,
      top: 9,
      width: 7,
    },
    dotAttention: {
      backgroundColor: colors.accent,
    },
    dotRunning: {
      backgroundColor: colors.textMuted,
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
