import { useCallback, useRef, useState } from 'react';

type UseOlderMessagesOptions = {
  conversationId: number | null;
  /** Older pages only make sense once the thread has rendered rows. */
  enabled: boolean;
  loading: boolean;
  onLoadOlderMessages?: () => Promise<number | null>;
};

/**
 * Owns the "load older messages" page state for one open chat.
 *
 * A skipped controller call (null) means "try again later", never "start of
 * history", so a request that ran while the thread was still mounting cannot
 * permanently disable pagination for the conversation.
 */
export function useOlderMessages({
  conversationId,
  enabled,
  loading,
  onLoadOlderMessages,
}: UseOlderMessagesOptions) {
  const [older, setOlder] = useState<{
    conversationId: number | null;
    hasMore: boolean;
    loading: boolean;
  }>({ conversationId, hasMore: true, loading: false });
  const loadingRef = useRef<{ conversationId: number | null } | null>(null);
  const hasOlder = older.conversationId === conversationId ? older.hasMore : true;
  const loadingOlder = older.conversationId === conversationId && older.loading;

  const loadOlder = useCallback(async () => {
    if (
      !onLoadOlderMessages ||
      !hasOlder ||
      loadingOlder ||
      loading ||
      !enabled ||
      loadingRef.current?.conversationId === conversationId
    ) {
      return;
    }

    loadingRef.current = { conversationId };
    setOlder({ conversationId, hasMore: true, loading: true });

    try {
      const count = await onLoadOlderMessages();

      if (count === null) {
        setOlder((current) =>
          current.conversationId === conversationId
            ? { ...current, loading: false }
            : current
        );
        return;
      }

      setOlder({ conversationId, hasMore: count > 0, loading: false });
    } catch {
      setOlder((current) =>
        current.conversationId === conversationId
          ? { conversationId, hasMore: true, loading: false }
          : current
      );
    } finally {
      if (loadingRef.current?.conversationId === conversationId) {
        loadingRef.current = null;
      }
    }
  }, [conversationId, enabled, hasOlder, loading, loadingOlder, onLoadOlderMessages]);

  return { loadOlder, loadingOlder };
}
