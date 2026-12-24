/** Public API of the navigation slice. */
export { useBottomContentInset } from './hooks/useBottomContentInset';
export { BOTTOM_NAV_SLOT_COUNT, BottomNavDestination } from './state/bottom-navigation';
export { BottomNavigationProvider, useBottomNavigation } from './state/bottom-navigation-context';
export { NavigationFooterProvider, useNavigationFooter } from './state/navigation-footer';
export {
  EVERYTHING_OPTION_ID,
  QUICK_SWITCH_CHANNEL_LIMIT,
  buildQuickSwitchOptions,
  buildScopeOptions,
  parseStoredScope,
  resolveScopeAvailability,
  scopeForOption,
  scopeLabel,
  serializeScope,
  type ScopeOption,
  type ScopeResolution,
  type ScopeSnapshot,
} from './state/scope';
export { ScopeProvider, useScope } from './state/scope-context';
export { AccountSheet } from './ui/AccountSheet';
export { AppSidebar, getInitials } from './ui/AppSidebar';
export {
  AppTopBar,
  appTopBarHeight,
  APP_TOP_BAR_BASE_HEIGHT,
  type AppTopBarProps,
  type TopBarContext,
  type TopBarState,
} from './ui/AppTopBar';
export { DetailTopBar, RootTopBar } from './ui/AppTopBars';
export { BottomNavigationBar } from './ui/BottomNavigation';
export { NavigationFooter } from './ui/NavigationFooter';
export { OrientationController } from './ui/OrientationController';
export { SidebarButton } from './ui/SidebarButton';
export { TabletShell } from './ui/TabletShell';
