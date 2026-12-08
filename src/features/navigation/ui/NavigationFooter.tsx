import { useNavigationFooter } from '@/features/navigation/state/navigation-footer';

import { BottomNavigation } from '@/features/navigation/ui/BottomNavigation';

/** Shared host for the single floating footer used across the authenticated app. */
export function NavigationFooter() {
  const { visible } = useNavigationFooter();

  return visible ? <BottomNavigation /> : null;
}
