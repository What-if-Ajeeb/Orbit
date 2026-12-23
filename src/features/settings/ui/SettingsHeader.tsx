import { router, type Href } from 'expo-router';
import type { ReactNode } from 'react';

import { useSidebar } from '@/shared/shell/sidebar-context';
import { DetailTopBar } from '@/features/navigation';

type SettingsHeaderProps = {
  title: string;
  right?: ReactNode;
  /** Where to go when there is no screen to return to. */
  fallback?: Href;
  onBack?: () => void;
  /** Show the workspace menu instead of a back control on root screens. */
  menu?: boolean;
};

/** Detail-style settings header with a back circle, title pill and optional trailing action. */
export function SettingsHeader({
  title,
  right,
  fallback = '/settings' as Href,
  onBack,
  menu = false,
}: SettingsHeaderProps) {
  const { open: openSidebar } = useSidebar();

  function goBack() {
    if (onBack) {
      onBack();
      return;
    }

    if (menu) {
      openSidebar();
      return;
    }

    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace(fallback);
  }

  return <DetailTopBar title={title} onBack={goBack} right={right} fallback={fallback} />;
}
