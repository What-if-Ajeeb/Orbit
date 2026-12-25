import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/shared/ui/AppText';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { RobotMark } from '@/shared/ui/RobotMark';
import { usePressScale, usePulse } from '@/shared/hooks/useMotion';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { withAlpha } from '@/shared/utils/color';
import { spacing } from '@/shared/theme/theme';

/** Height of the circular Orbit mark at the center of a root bar. */
export const APP_TOP_BAR_BASE_HEIGHT = 64;

/** Total height a floating root bar occupies; screens pad their scroll content by this. */
export function appTopBarHeight(insetsTop: number): number {
  return insetsTop + 6 + APP_TOP_BAR_BASE_HEIGHT + 12;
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
  /** What the pill under the logo says about the current work. */
  context?: TopBarContext;
};

type DetailProps = {
  variant: 'detail';
  onBack: () => void;
  /** Overrides the back chevron (for example a close control on a modal). */
  leftIcon?: keyof typeof Ionicons.glyphMap;
  leftLabel?: string;
  title: string;
  statusLabel?: string;
  statusColor?: string;
  onOpenDetails?: () => void;
  onMore?: () => void;
  onHelp?: () => void;
  helpLabel?: string;
  /** Custom trailing control; replaces the more/help circle. */
  right?: ReactNode;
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
 * The single app top bar, matching the Claude Duet shell:
 * root screens get a menu circle, a 64dp Orbit mark with an overlapping
 * status pill, and an account circle; detail screens get a back circle, a
 * title/status pill and an optional trailing action; conversations get
 * menu/back, a thread pill and more.
 */
export function AppTopBar(props: AppTopBarProps) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const isRoot = props.variant === 'root';
  const elevated = props.elevated === true;
  const busy = props.variant === 'root' && props.context?.busy === true;
  const logoPress = usePressScale(0.92);
  const state: TopBarState =
    props.variant === 'root'
      ? props.context?.state ?? (busy ? 'working' : 'idle')
      : props.variant === 'conversation'
        ? props.state ?? 'idle'
        : 'idle';
  const contextVisible =
    props.variant === 'root' && state !== 'idle' && Boolean(props.context?.title);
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
  const [breathe] = useState(() => new Animated.Value(0));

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

  useEffect(() => {
    if (!isRoot || state !== 'idle' || reducedMotion) {
      breathe.setValue(0);
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    loop.start();

    return () => loop.stop();
  }, [breathe, isRoot, reducedMotion, state]);

  const rotation = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const breatheScale = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.035] });
  const breatheOpacity = breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] });

  return (
    <View
      testID="app-top-bar"
      style={[
        styles.bar,
        props.variant === 'root' && styles.barRoot,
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
            style={({ pressed }) => [
              styles.iconButton,
              styles.sideRoot,
              styles.glass,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="menu" size={22} color={colors.text} />
          </Pressable>

          <View style={styles.centerSlot}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Orbit home"
              accessibilityLiveRegion="polite"
              disabled={!props.onLogoPress}
              hitSlop={4}
              onPress={props.onLogoPress}
              onPressIn={logoPress.onPressIn}
              onPressOut={logoPress.onPressOut}
              style={({ pressed }) => [
                styles.centerControl,
                styles.logoButton,
                pressed && styles.pressed,
              ]}
            >
              <Animated.View style={logoPress.animatedStyle}>
                <Animated.View
                  style={[
                    styles.logoMark,
                    state === 'idle' && {
                      opacity: breatheOpacity,
                      transform: [{ scale: breatheScale }],
                    },
                    state === 'needs' && { opacity: needsPulse },
                  ]}
                >
                  <Animated.View style={{ transform: [{ rotate: rotation }] }}>
                    <RobotMark active={busy} size={44} />
                  </Animated.View>
                  {contextVisible && state === 'ready' ? (
                    <View style={styles.emblemCheck}>
                      <Ionicons name="checkmark" size={11} color={colors.success} />
                    </View>
                  ) : null}
                </Animated.View>
              </Animated.View>
            </Pressable>

            {contextVisible ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${props.context?.title}${
                  props.context?.subtitle ? `, ${props.context.subtitle}` : ''
                }`}
                accessibilityLiveRegion="polite"
                disabled={!props.onContextPress}
                hitSlop={4}
                onPress={props.onContextPress}
                style={({ pressed }) => [
                  styles.contextPill,
                  styles.glass,
                  pressed && styles.pressed,
                ]}
              >
                <View style={[styles.stateDot, { backgroundColor: stateColor }]} />
                <AppText numberOfLines={1} variant="caption" style={styles.pillTitle}>
                  {props.context?.title}
                </AppText>
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Account"
            hitSlop={4}
            onPress={props.onAccount}
            style={({ pressed }) => [styles.iconButton, styles.sideRoot, pressed && styles.pressed]}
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
                styles.glass,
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
                  <Ionicons name={props.icon} size={18} color={colors.textMuted} />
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
            accessibilityLabel={props.leftLabel ?? 'Back'}
            hitSlop={4}
            onPress={props.onBack}
            style={({ pressed }) => [styles.iconButton, styles.glass, pressed && styles.pressed]}
          >
            <Ionicons name={props.leftIcon ?? 'chevron-back'} size={24} color={colors.text} />
          </Pressable>

          <View style={styles.centerSlot}>
            <Pressable
              accessibilityRole={props.onOpenDetails ? 'button' : undefined}
              accessibilityLabel={`${props.title}${props.statusLabel ? `, ${props.statusLabel}` : ''}${props.onOpenDetails ? '. Open details' : ''}`}
              disabled={!props.onOpenDetails}
              onPress={props.onOpenDetails}
              style={({ pressed }) => [
                styles.titlePill,
                styles.glass,
                pressed && styles.pressed,
              ]}
            >
              <AppText numberOfLines={1} variant="bodySmall" style={styles.title}>
                {props.title}
              </AppText>
              {props.statusLabel ? (
                <View style={styles.statusRow}>
                  <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={[
                      styles.statusDot,
                      { backgroundColor: props.statusColor ?? colors.textMuted },
                    ]}
                  />
                  <AppText numberOfLines={1} variant="caption" style={styles.statusText}>
                    {props.statusLabel}
                  </AppText>
                </View>
              ) : null}
            </Pressable>
          </View>

          {props.right ? (
            <View style={[styles.iconButton, styles.rightSlot]}>{props.right}</View>
          ) : props.onMore || props.onHelp ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                props.onMore
                  ? props.runningCount
                    ? `More options, ${props.runningCount} task${props.runningCount === 1 ? '' : 's'} running`
                    : 'More options'
                  : props.helpLabel ?? 'Help'
              }
              hitSlop={4}
              onPress={props.onMore ?? props.onHelp}
              style={({ pressed }) => [styles.iconButton, styles.glass, pressed && styles.pressed]}
            >
              <Ionicons
                name={props.onMore ? 'ellipsis-horizontal' : 'help-circle-outline'}
                size={20}
                color={colors.text}
              />
              {props.runningCount ? <View style={styles.runningDot} /> : null}
            </Pressable>
          ) : (
            <View style={styles.iconButton} />
          )}
        </>
      )}
    </View>
  );
}

const makeStyles = ({ colors, isLight }: AppTheme) => {
  const glassBackground = isLight ? colors.surface : '#333333';
  const glassBorder = isLight
    ? withAlpha(colors.border, 0.85)
    : withAlpha('#ffffff', 0.1);

  return StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 6,
      minHeight: 52,
      paddingHorizontal: spacing.md,
      paddingBottom: 6,
      backgroundColor: 'transparent',
    },
    barRoot: {
      alignItems: 'flex-start',
      minHeight: APP_TOP_BAR_BASE_HEIGHT,
      paddingBottom: 12,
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
    sideRoot: {
      // Center the 44dp circle on the 64dp Orbit mark.
      marginTop: 10,
    },
    rightSlot: {
      overflow: 'hidden',
    },
    centerSlot: {
      alignItems: 'center',
      flex: 1,
      minWidth: 0,
    },
    centerControl: {
      alignItems: 'center',
      justifyContent: 'center',
      maxWidth: 220,
      minWidth: 0,
    },
    logoButton: {
      alignItems: 'center',
      height: 64,
      justifyContent: 'center',
      width: 64,
    },
    logoMark: {
      alignItems: 'center',
      height: 46,
      justifyContent: 'center',
      width: 46,
    },
    glass: {
      backgroundColor: glassBackground,
      borderColor: glassBorder,
      borderWidth: StyleSheet.hairlineWidth,
      ...(isLight
        ? {
            shadowColor: '#000000',
            shadowOpacity: 0.04,
            shadowRadius: 7,
            shadowOffset: { width: 0, height: 2 },
            elevation: 2,
          }
        : { elevation: 0 }),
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
    contextPill: {
      position: 'absolute',
      top: 52,
      zIndex: 2,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      height: 24,
      maxWidth: 220,
      paddingHorizontal: 10,
      borderRadius: 12,
    },
    pillSubRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    stateDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    pillMeta: {
      flex: 1,
      minWidth: 0,
    },
    pillTitle: {
      color: colors.text,
      fontWeight: '600',
      fontSize: 13,
      lineHeight: 17,
    },
    pillSub: {
      fontSize: 11,
      lineHeight: 14,
      fontWeight: '500',
      color: colors.textMuted,
    },
    titlePill: {
      alignItems: 'center',
      justifyContent: 'center',
      maxWidth: 280,
      minHeight: 48,
      gap: 1,
      borderRadius: 24,
      paddingHorizontal: 16,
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
      borderRadius: 26,
      flexDirection: 'row',
      flexShrink: 1,
      gap: 8,
      minHeight: 52,
      minWidth: 0,
      paddingHorizontal: 8,
      paddingRight: 12,
    },
    conversationIcon: {
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: 18,
      height: 36,
      justifyContent: 'center',
      width: 36,
    },
    conversationIconText: {
      color: colors.text,
      fontWeight: '600',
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
};
