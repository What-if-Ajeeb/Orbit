import Ionicons from '@expo/vector-icons/Ionicons';
import { router, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBottomNavigation } from '@/features/navigation/state/bottom-navigation-context';
import { useAppTheme, useStyles, type AppTheme } from '@/shared/theme/context';
import { useEntrance, usePressScale } from '@/shared/hooks/useMotion';
import { isNavPathActive, type BottomNavSlot } from '@/features/navigation/state/bottom-navigation';
import { withAlpha } from '@/shared/utils/color';
import { haptic } from '@/platform/haptics/haptics';
import { layout, radius, spacing, typography } from '@/shared/theme/theme';

/** Shared with the app layout so main-screen content is never covered by the pill. */
export const BOTTOM_NAV_PILL_HEIGHT = layout.touchTarget + spacing.xs * 2;

/** Full vertical space the floating pill needs, including the device safe area. */
export function bottomNavReserve(insetsBottom: number): number {
  return BOTTOM_NAV_PILL_HEIGHT + Math.max(insetsBottom, spacing.sm) + spacing.md;
}

export const BOTTOM_NAV_RESERVE = bottomNavReserve(0);

const BOTTOM_NAV_MAX_WIDTH = 420;

type BottomNavigationBarProps = {
  slots: readonly BottomNavSlot[];
  activePath: string | null;
  onSelect?: (slot: BottomNavSlot) => void;
  preview?: boolean;
  /** Attention counts keyed by destination id, e.g. { tasks: 2 }. */
  badges?: Readonly<Record<string, number>>;
};

function navIcon(icon: string): keyof typeof Ionicons.glyphMap {
  return icon in Ionicons.glyphMap
    ? (icon as keyof typeof Ionicons.glyphMap)
    : 'extension-puzzle-outline';
}

function activeIconFor(icon: string): string {
  return icon.endsWith('-outline') ? icon.slice(0, -'-outline'.length) : icon;
}

type SlotLayout = { x: number; width: number };

function NavSlot({
  slot,
  active,
  disabled,
  badge = 0,
  onSelect,
  onMeasure,
}: {
  slot: BottomNavSlot;
  active: boolean;
  disabled: boolean;
  badge?: number;
  onSelect: () => void;
  onMeasure: (layout: SlotLayout) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useStyles(makeStyles);
  const press = usePressScale(0.94);

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={`Open ${slot.destination.label}${
        badge > 0 ? `, ${badge} need input` : ''
      }`}
      accessibilityState={{ selected: active }}
      disabled={disabled}
      onLayout={(event) => {
        const { x, width } = event.nativeEvent.layout;
        onMeasure({ x, width });
      }}
      onPress={onSelect}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={styles.slot}
    >
      <Animated.View style={[styles.slotContent, press.animatedStyle]}>
        <View style={styles.iconWrap}>
          <Ionicons
            name={navIcon(active ? activeIconFor(slot.destination.icon) : slot.destination.icon)}
            size={20}
            color={active ? colors.accent : colors.textMuted}
          />
          {badge > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
            </View>
          ) : null}
        </View>
        <Text numberOfLines={1} style={[styles.label, active && styles.labelActive]}>
          {slot.destination.label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

/** Floating three-slot pill. Also reused, without positioning, by Settings preview. */
export function BottomNavigationBar({
  slots,
  activePath,
  onSelect,
  preview = false,
  badges,
}: BottomNavigationBarProps) {
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const entrance = useEntrance({ offsetY: 14, duration: 260, delay: 40 });
  const activeIndex = activePath
    ? slots.findIndex((slot) => isNavPathActive(activePath, slot.destination.href))
    : -1;
  const [layouts, setLayouts] = useState<Record<number, SlotLayout>>({});
  const [translateX] = useState(() => new Animated.Value(0));
  const [indicatorWidth] = useState(() => new Animated.Value(0));
  const positionedRef = useRef(false);
  const activeLayout = activeIndex >= 0 ? layouts[activeIndex] : undefined;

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

        {slots.map((slot, index) => {
          const active = index === activeIndex;

          return (
            <NavSlot
              key={slot.index}
              slot={slot}
              active={active}
              disabled={preview || !onSelect}
              badge={badges?.[slot.destination.id] ?? 0}
              onMeasure={(next) => measureSlot(index, next)}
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

/** The live bar mounted by the shared navigation footer host. */
export function BottomNavigation({
  badges,
}: {
  badges?: Readonly<Record<string, number>>;
}) {
  const { slots } = useBottomNavigation();
  const pathname = usePathname();

  return (
    <BottomNavigationBar
      slots={slots}
      activePath={pathname}
      badges={badges}
      onSelect={(slot) => {
        router.navigate(slot.destination.href);
      }}
    />
  );
}

const makeStyles = ({ colors, glass }: AppTheme) =>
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
    },
    indicator: {
      position: 'absolute',
      top: spacing.xs,
      bottom: spacing.xs,
      left: 0,
      borderRadius: radius.md,
      backgroundColor: colors.accentSoft,
    },
    slot: {
      flex: 1,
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
    label: {
      color: colors.textMuted,
      ...typography.caption,
      fontWeight: '600',
      maxWidth: '100%',
    },
    labelActive: {
      color: colors.accent,
    },
  });
