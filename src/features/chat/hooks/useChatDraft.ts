import { useCallback, useEffect, useRef, useState } from 'react';

import { getSessionValue, removeSessionValue, setSessionValue } from '@/platform/storage/session-storage';

export const CHAT_DRAFT_MAX_CHARS = 20_000;

const SAVE_DELAY_MS = 250;

type DraftState = {
  key: string;
  value: string;
};

function draftKey(userId: number, scopeAgentId: string, conversationId: number | null): string {
  return `orbit.chat.draft.${userId}.${scopeAgentId}.${conversationId ?? 'new'}`;
}

/**
 * Keeps one unsent message per conversation. Writes are debounced so typing a
 * long draft does not hammer SecureStore, and a pending change is flushed when
 * the conversation changes or the screen unmounts.
 */
export function useChatDraft(userId: number, scopeAgentId: string, conversationId: number | null) {
  const key = draftKey(userId, scopeAgentId, conversationId);
  const keyRef = useRef(key);
  const loadedKeyRef = useRef<string | null>(null);
  const dirtyKeyRef = useRef<string | null>(null);
  const latestRef = useRef('');
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loaded, setLoaded] = useState<DraftState | null>(null);
  const draft = loaded?.key === key ? loaded.value : '';

  const flush = useCallback((targetKey: string, value: string) => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (value) {
      void setSessionValue(targetKey, value);
    } else {
      void removeSessionValue(targetKey);
    }
  }, []);

  useEffect(() => {
    keyRef.current = key;
    loadedKeyRef.current = null;
    dirtyKeyRef.current = null;
    latestRef.current = '';

    let mounted = true;

    void getSessionValue(key).then((stored) => {
      if (!mounted || keyRef.current !== key) {
        return;
      }

      const restored = (stored ?? '').slice(0, CHAT_DRAFT_MAX_CHARS);
      const value = dirtyKeyRef.current === key ? latestRef.current : restored;
      latestRef.current = value;
      loadedKeyRef.current = key;
      setLoaded({ key, value });
    });

    return () => {
      mounted = false;

      if (saveTimerRef.current) {
        flush(keyRef.current, latestRef.current);
      }
    };
  }, [flush, key]);

  const setDraft = useCallback(
    (value: string) => {
      const normalized = value.slice(0, CHAT_DRAFT_MAX_CHARS);
      latestRef.current = normalized;
      dirtyKeyRef.current = keyRef.current;
      setLoaded({ key: keyRef.current, value: normalized });

      if (loadedKeyRef.current !== keyRef.current) {
        return;
      }

      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }

      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        void setSessionValue(keyRef.current, normalized);
      }, SAVE_DELAY_MS);
    },
    []
  );

  const clearDraft = useCallback(() => {
    latestRef.current = '';
    dirtyKeyRef.current = keyRef.current;
    setLoaded({ key: keyRef.current, value: '' });

    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    if (loadedKeyRef.current === keyRef.current) {
      void removeSessionValue(keyRef.current);
    }
  }, []);

  return { draft, setDraft, clearDraft };
}
