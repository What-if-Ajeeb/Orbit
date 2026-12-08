import { createContext, useContext, useMemo, type PropsWithChildren } from 'react';
import { useGlobalSearchParams, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bottomNavReserve } from '@/features/navigation/ui/BottomNavigation';
import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { isBottomNavRoute, type BottomNavChatParams } from '@/features/navigation/state/bottom-navigation';

type NavigationFooterContextValue = {
  /** Whether the shared floating footer is currently mounted. */
  visible: boolean;
  /** Bottom padding applied once by the app layout to the active screen. */
  reserve: number;
};

const FALLBACK_VALUE: NavigationFooterContextValue = { visible: false, reserve: 0 };

const NavigationFooterContext = createContext<NavigationFooterContextValue>(FALLBACK_VALUE);

/**
 * Single source of truth for footer visibility. Route policy lives in
 * `src/lib/bottom-navigation.ts`; the shell decides whether a floating footer
 * makes sense for the current device and keyboard state.
 */
export function NavigationFooterProvider({ children }: PropsWithChildren) {
  const pathname = usePathname();
  const params = useGlobalSearchParams<BottomNavChatParams>();
  const { layout } = useTabletLayout();
  const insets = useSafeAreaInsets();

  const visible =
    layout.showBottomNav &&
    isBottomNavRoute(pathname, params) &&
    !layout.keyboardVisible;

  const value = useMemo<NavigationFooterContextValue>(
    () => ({
      visible,
      reserve: visible ? bottomNavReserve(insets.bottom) : 0,
    }),
    [insets.bottom, visible]
  );

  return (
    <NavigationFooterContext.Provider value={value}>{children}</NavigationFooterContext.Provider>
  );
}

export function useNavigationFooter(): NavigationFooterContextValue {
  return useContext(NavigationFooterContext);
}
