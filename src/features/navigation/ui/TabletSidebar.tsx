import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SidebarContent } from '@/features/navigation/ui/AppSidebar';
import { useTabletLayout } from '@/platform/layout/tablet-layout-context';
import { useStyles, type AppTheme } from '@/shared/theme/context';
import { layout as themeLayout, spacing } from '@/shared/theme/theme';

const COLLAPSED_RAIL_WIDTH = themeLayout.touchTarget + 8 + spacing.sm * 2;

/** Always-visible navigation rail/panel for landscape tablets. */
export function TabletSidebar() {
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { layout, sidebarCollapsed, toggleSidebar } = useTabletLayout();

  return (
    <View
      testID="tablet-sidebar"
      style={[
        styles.sidebar,
        sidebarCollapsed && styles.sidebarRail,
        {
          width: sidebarCollapsed ? COLLAPSED_RAIL_WIDTH : layout.sidebarWidth,
          paddingTop: insets.top,
          paddingBottom: Math.max(insets.bottom, spacing.md),
        },
      ]}
    >
      <SidebarContent
        variant="persistent"
        collapsed={sidebarCollapsed}
        onCollapse={toggleSidebar}
        onNavigate={(href: Href) => router.navigate(href)}
      />
    </View>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
    sidebar: {
      backgroundColor: colors.background,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderRightColor: colors.border,
      paddingHorizontal: spacing.md,
    },
    sidebarRail: {
      paddingHorizontal: spacing.sm,
    },
  });
