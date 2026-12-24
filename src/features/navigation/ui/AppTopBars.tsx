import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';

import { useSession } from '@/platform/auth/context';
import { useSidebar } from '@/shared/shell/sidebar-context';

import { AccountSheet } from './AccountSheet';
import { getInitials } from './AppSidebar';
import { AppTopBar, type TopBarContext } from './AppTopBar';

type RootTopBarProps = {
  onLogoPress?: () => void;
  onContextPress?: () => void;
  context?: TopBarContext;
  elevated?: boolean;
  floating?: boolean;
};

/**
 * Root-screen shell bar: menu (opens the shared sidebar), the Orbit mark with
 * an optional work-state pill, and the account avatar + sheet.
 */
export function RootTopBar({
  onLogoPress,
  onContextPress,
  context,
  elevated = true,
  floating = true,
}: RootTopBarProps) {
  const { open } = useSidebar();
  const { user } = useSession();
  const [accountOpen, setAccountOpen] = useState(false);
  const initials = (user ? getInitials(user.name) : '') || 'O';

  return (
    <>
      <AppTopBar
        variant="root"
        floating={floating}
        elevated={elevated}
        onMenu={open}
        onLogoPress={onLogoPress}
        onContextPress={onContextPress}
        context={context}
        onAccount={() => setAccountOpen(true)}
        initials={initials}
      />
      <AccountSheet
        visible={accountOpen}
        onClose={() => setAccountOpen(false)}
        initials={initials}
      />
    </>
  );
}

type DetailTopBarProps = {
  title: string;
  statusLabel?: string;
  statusColor?: string;
  fallback?: Href;
  onBack?: () => void;
  leftIcon?: keyof typeof Ionicons.glyphMap;
  leftLabel?: string;
  onMore?: () => void;
  onHelp?: () => void;
  helpLabel?: string;
  right?: ReactNode;
  runningCount?: number;
  elevated?: boolean;
};

/**
 * Detail-screen shell bar: back circle with a safe fallback, title/status
 * pill, and an optional trailing action.
 */
export function DetailTopBar({
  title,
  statusLabel,
  statusColor,
  fallback = '/' as Href,
  onBack,
  leftIcon,
  leftLabel,
  onMore,
  onHelp,
  helpLabel,
  right,
  runningCount,
  elevated = false,
}: DetailTopBarProps) {
  function goBack() {
    if (onBack) {
      onBack();
      return;
    }

    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace(fallback);
  }

  return (
    <AppTopBar
      variant="detail"
      onBack={goBack}
      leftIcon={leftIcon}
      leftLabel={leftLabel}
      title={title}
      statusLabel={statusLabel}
      statusColor={statusColor}
      onMore={onMore}
      onHelp={onHelp}
      helpLabel={helpLabel}
      right={right}
      runningCount={runningCount}
      elevated={elevated}
    />
  );
}
