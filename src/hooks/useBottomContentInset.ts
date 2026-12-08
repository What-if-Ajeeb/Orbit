import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNavigationFooter } from '@/context/navigation-footer';
import { spacing } from '@/shared/theme/theme';

/**
 * Bottom padding for scroll/content inside a screen.
 *
 * The floating tab pill is reserved once by the app layout, so screens only add
 * a small breathing gap. On detail routes the footer is hidden, so the screen
 * owns the device safe area instead.
 */
export function useBottomContentInset(): number {
  const insets = useSafeAreaInsets();
  const { visible } = useNavigationFooter();

  return visible ? spacing.lg : Math.max(insets.bottom, spacing.sm) + spacing.lg;
}
