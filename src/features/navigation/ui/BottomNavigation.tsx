import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { AppText } from '@/shared/ui/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { withAlpha } from '@/shared/utils/color';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance, usePressScale } from '@/shared/hooks/useMotion';
import { haptic } from '@/platform/haptics/haptics';
import { isNavPathActive } from '@/features/navigation/state/bottom-navigation';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

import {
  hrefForFooterSlot,
  normalizeFooterSlot,
  scopeForQuickSwitchOption,
  useFooterNavigation,
  type FooterDots,
  type FooterSlot,
  type FooterSlotLike,
} from './footer-navigation';
import { FooterQuickSwitcherSheet } from './FooterQuickSwitcherSheet';
import { FooterReplaceSheet } from './FooterReplaceSheet';
import { FooterSlotActionsSheet } from './FooterSlotActionsSheet';

/** Shared with the app layout so main-screen content is never covered by the pill. */
export const BOTTOM_NAV_PILL_HEIGHT = layout.touchTarget + spacing.xs * 2;

/** Full vertical space the floating pill needs, including the device safe area. */
export function bottomNavReserve(insetsBottom: number): number {
  return BOTTOM_NAV_PILL_HEIGHT + Math.max(insetsBottom, spacing.sm) + spacing.md;
}

export const BOTTOM_NAV_RESERVE = bottomNavReserve(0);

const BOTTOM_NAV_MAX_WIDTH = 420;

/** Below this width labels are dropped; icons and a11y labels keep the bar usable. */
export const BOTTOM_NAV_COMPACT_WIDTH = 360;

export function isBottomNavCompact(width: number): boolean {
  return width < BOTTOM_NAV_COMPACT_WIDTH;
}

type BottomNavigationBarProps = {
  slots: readonly FooterSlotLike[];
  activePath: string | null;
  onSelect?: (slot: FooterSlot) => void;
  /** Long-press (pin, unpin, quick switch). Omit to disable the gesture. */
  onLongPressSlot?: (slot: FooterSlot) => void;
  preview?: boolean;
  /** Attention counts keyed by destination id, e.g. { tasks: 2 }. */
  badges?: Readonly<Record<string, number>>;
  /** Attention dots keyed by destination id or channel id. */
  dots?: FooterDots;
  /** Test/embed override for the narrow-width label rule. */
  compact?: boolean;
};

function navIcon(icon: string): keyof typeof Ionicons.glyphMap {
  return icon in Ionicons.glyphMap
    ? (icon as keyof typeof Ionicons.glyphMap)
    : 'extension-puzzle-outline';
}

function activeIconFor(icon: string): string {
  return icon.endsWith('-outline') ? icon.slice(0, -'-outline'.length) : icon;
}

function dotForSlot(slot: FooterSlot, dots: FooterDots | undefined): boolean {
  if (!dots) {
    return false;
  }

  return Boolean(
    dots[slot.destinationId] || (slot.channelId ? dots[slot.channelId] : false)
  );
}

type SlotLayout = { x: number; width: number };

function NavSlot({
  slot,
  active,
  disabled,
  badge = 0,
  dot = false,
  compact,
  onSelect,
  onLongPress,
  onMeasure,
}: {
  slot: FooterSlot;
  active: boolean;
  disabled: boolean;
  badge?: number;
  dot?: boolean;
  compact: boolean;
  onSelect: () => void;
  onLongPress?: () => void;
  onMeasure: (layout: SlotLayout) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const press = usePressScale(0.94);
  const status = !slot.available
    ? ', unavailable'
    : dot
      ? slot.destinationId === 'tasks'
        ? ', needs input'
        : ', unread'
      : '';
  const dotColor = slot.destinationId === 'tasks' ? colors.warning : colors.accent;

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={`Open ${slot.label}${status}`}
      accessibilityHint={onLongPress ? 'Long press for footer options' : undefined}
      accessibilityState={{ selected: active, disabled: !slot.available }}
      delayLongPress={350}
      disabled={disabled}
      onLayout={(event) => {
        const { x, width } = event.nativeEvent.layout;
        onMeasure({ x, width });
      }}
      onLongPress={onLongPress}
      onPress={onSelect}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={styles.slot}
    >
      <Animated.View style={[styles.slotContent, press.animatedStyle]}>
        <View style={styles.iconWrap}>
          <Ionicons
            name={navIcon(active ? activeIconFor(slot.icon) : slot.icon)}
            size={20}
            color={active ? colors.text : slot.available ? colors.textMuted : colors.textFaint}
          />
          {badge > 0 ? (
            <View style={styles.badge}>
              <AppText style={styles.badgeText}>{badge > 99 ? '99+' : badge}</AppText>
            </View>
          ) : dot ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              testID={`footer-dot-${slot.destinationId}`}
              style={[styles.dot, { backgroundColor: dotColor }]}
            />
          ) : null}
        </View>
        {compact ? null : (
          <AppText
            ellipsizeMode="tail"
            numberOfLines={1}
            style={[
              styles.label,
              active && styles.labelActive,
              !slot.available && styles.labelUnavailable,
            ]}
          >
            {slot.label}
          </AppText>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** Floating three-slot pill. Also reused, without positioning, by Settings preview. */
export function BottomNavigationBar({
  slots,
  activePath,
  onSelect,
  onLongPressSlot,
  preview = false,
  badges,
  dots,
  compact,
}: BottomNavigationBarProps) {
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const entrance = useEntrance({ offsetY: 14, duration: 260, delay: 40 });
  const normalizedSlots = useMemo(
    () => slots.map((slot, index) => normalizeFooterSlot(slot, index)),
    [slots]
  );
  const activeIndex = activePath
    ? normalizedSlots.findIndex((slot) =>
        isNavPathActive(activePath, hrefForFooterSlot(slot))
      )
    : -1;
  const [layouts, setLayouts] = useState<Record<number, SlotLayout>>({});
  const [translateX] = useState(() => new Animated.Value(0));
  const [indicatorWidth] = useState(() => new Animated.Value(0));
  const positionedRef = useRef(false);
  const activeLayout = activeIndex >= 0 ? layouts[activeIndex] : undefined;
  const isCompact = compact ?? isBottomNavCompact(width);

  useEffect(() => {
    if (!activeLayout) {
      return;
    }

    indicatorWidth.setValue(activeLayout.width);

    if (!positionedRef.current) {
      translateX.setValue(activeLayout.x);
      positionedRef.current = true;
      return;
    }

    Animated.spring(translateX, {
      toValue: activeLayout.x,
      speed: 20,
      bounciness: 5,
      useNativeDriver: true,
    }).start();
  }, [activeLayout, indicatorWidth, translateX]);

  function measureSlot(index: number, next: SlotLayout) {
    setLayouts((previous) => {
      const current = previous[index];

      if (current && current.x === next.x && current.width === next.width) {
        return previous;
      }

      return { ...previous, [index]: next };
    });
  }

  return (
    <View
      pointerEvents={preview ? 'auto' : 'box-none'}
      style={[
        styles.container,
        preview ? styles.previewContainer : styles.floatingContainer,
        !preview && { bottom: Math.max(insets.bottom, spacing.sm) },
      ]}
    >
      <Animated.View
        accessibilityRole="tablist"
        testID="bottom-navigation-pill"
        style={[styles.pill, entrance]}
      >
        {activeLayout ? (
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
            style={[
              styles.indicator,
              {
                width: indicatorWidth,
                transform: [{ translateX }],
              },
            ]}
          />
        ) : null}

        {normalizedSlots.map((slot, index) => {
          const active = index === activeIndex;

          return (
            <NavSlot
              key={`${slot.index}:${slot.destinationId}`}
              slot={slot}
              active={active}
              compact={isCompact}
              disabled={preview || !onSelect}
              badge={badges?.[slot.destinationId] ?? 0}
              dot={dotForSlot(slot, dots)}
              onMeasure={(next) => measureSlot(index, next)}
              onLongPress={
                preview || !onLongPressSlot ? undefined : () => onLongPressSlot(slot)
              }
              onSelect={() => {
                if (!active) {
                  haptic('selection');
                }

                onSelect?.(slot);
              }}
            />
          );
        })}
      </Animated.View>
    </View>
  );
}

type PinTarget = { channelId: string; label: string };

/** The live bar mounted by the shared navigation footer host. */
export function BottomNavigation({
  badges,
}: {
  badges?: Readonly<Record<string, number>>;
}) {
  const footer = useFooterNavigation();
  const pathname = usePathname();
  const [quickSwitchOpen, setQuickSwitchOpen] = useState(false);
  const [pinnedSlot, setPinnedSlot] = useState<FooterSlot | null>(null);
  const [pinTarget, setPinTarget] = useState<PinTarget | null>(null);

  return (
    <>
      <BottomNavigationBar
        slots={footer.slots}
        activePath={pathname}
        badges={badges}
        dots={footer.dots}
        onSelect={(slot) => {
          router.navigate(hrefForFooterSlot(slot));
        }}
        onLongPressSlot={(slot) => {
          if (slot.channelId) {
            setPinnedSlot(slot);
            return;
          }

          if (slot.destinationId === 'chat') {
            setQuickSwitchOpen(true);
          }
        }}
      />

      <FooterSlotActionsSheet
        slot={pinnedSlot}
        onClose={() => setPinnedSlot(null)}
        onUnpin={(index) => {
          footer.unpinSlot(index);
          setPinnedSlot(null);
        }}
      />

      <FooterQuickSwitcherSheet
        visible={quickSwitchOpen}
        options={footer.quickSwitchOptions}
        scope={footer.scope}
        onClose={() => setQuickSwitchOpen(false)}
        onSelect={(option) => {
          footer.setScope(scopeForQuickSwitchOption(option));
          setQuickSwitchOpen(false);
        }}
        onPinChannel={(channelId, label) => {
          setQuickSwitchOpen(false);
          setPinTarget({ channelId, label });
        }}
      />

      <FooterReplaceSheet
        visible={pinTarget !== null}
        channelName={pinTarget?.label ?? ''}
        slots={footer.slots}
        onClose={() => setPinTarget(null)}
        onSelect={(replaceIndex) => {
          if (pinTarget) {
            footer.pinChannel(pinTarget.channelId, replaceIndex);
          }

          setPinTarget(null);
        }}
      />
    </>
  );
}

const makeStyles = ({ colors, glass, isLight }: AppTheme) =>
  StyleSheet.create({
    container: {
      left: 0,
      right: 0,
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
    },
    floatingContainer: {
      position: 'absolute',
    },
    previewContainer: {
      width: '100%',
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      width: '100%',
      maxWidth: BOTTOM_NAV_MAX_WIDTH,
      minHeight: BOTTOM_NAV_PILL_HEIGHT,
      paddingHorizontal: spacing.xs,
      paddingVertical: spacing.xs,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glass.border,
      // Translucent so content shows through while scrolling underneath.
      backgroundColor: withAlpha(colors.surface, 0.92),
      ...(isLight
        ? {
            shadowColor: '#000000',
            shadowOpacity: 0.04,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 2 },
            elevation: 2,
          }
        : {}),
    },
    indicator: {
      position: 'absolute',
      top: spacing.xs,
      bottom: spacing.xs,
      left: 0,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceAlt,
    },
    slot: {
      flex: 1,
      minWidth: layout.iconButton,
      minHeight: layout.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
    },
    slotContent: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
      paddingHorizontal: 4,
      maxWidth: '100%',
    },
    iconWrap: {
      position: 'relative',
    },
    badge: {
      position: 'absolute',
      top: -5,
      right: -11,
      minWidth: 16,
      minHeight: 16,
      borderRadius: 8,
      paddingHorizontal: 3,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent,
    },
    badgeText: {
      color: colors.onInverse,
      fontSize: 9,
      fontWeight: '700',
    },
    dot: {
      position: 'absolute',
      top: -2,
      right: -5,
      width: 8,
      height: 8,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: colors.surface,
    },
    label: {
      color: colors.textMuted,
      ...typography.caption,
      fontWeight: '600',
      maxWidth: 72,
    },
    labelActive: {
      color: colors.text,
      fontWeight: '700',
    },
    labelUnavailable: {
      color: colors.textFaint,
      textDecorationLine: 'line-through',
    },
  });
