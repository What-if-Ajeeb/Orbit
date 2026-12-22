import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import type { Channel } from '@/engine/channels';
import { useScope } from '@/features/navigation';
import { scopeChatHref, scopeKey } from '@/features/scope/ui/scopeNavigation';

/**
 * Opens the thread the app-wide scope points at when the user lands on the
 * main chat. A channel route echoes its selection back into scope, so the
 * handled key stops a second jump; navigate (never push) keeps the stack flat.
 */
export function useScopeChatRedirect({
  activeChannelId,
  channels,
}: {
  /** The channel route's channel, or null on the main chat. */
  activeChannelId: string | null;
  channels: readonly Channel[];
}) {
  const router = useRouter();
  const { scope } = useScope();
  const handledScope = useRef<string | null>(null);

  useEffect(() => {
    if (activeChannelId !== null) {
      return;
    }

    const key = scopeKey(scope);

    if (handledScope.current === key) {
      return;
    }

    handledScope.current = key;

    if (scope.kind === 'everything') {
      return;
    }

    const href = scopeChatHref(scope, channels);

    if (href) {
      router.navigate(href);
    }
  }, [activeChannelId, channels, router, scope]);
}
