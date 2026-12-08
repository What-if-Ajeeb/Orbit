import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

import {
  loadOnboardingFlag,
  persistOnboardingCompletion,
  resolveOnboardingState,
} from '@/features/onboarding/state/onboarding';

type OnboardingContextValue = {
  /** True once the user has finished the current onboarding version. */
  completed: boolean;
  /** True while the flag and the local account migration are being resolved. */
  isLoading: boolean;
  /** Marks onboarding complete in memory immediately, then persists it. */
  complete: () => Promise<void>;
};

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

async function countLocalAccounts(
  db: ReturnType<typeof useSQLiteContext>
): Promise<number | null> {
  try {
    const row = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM users'
    );
    return row?.count ?? 0;
  } catch (error) {
    console.warn('Could not check local accounts for onboarding.', error);
    return null;
  }
}

export function OnboardingProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [completed, setCompleted] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    void (async () => {
      const storedValue = await loadOnboardingFlag();
      const localAccountCount = await countLocalAccounts(db);
      const resolution = resolveOnboardingState({ storedValue, localAccountCount });

      if (resolution.persistCompletion) {
        try {
          await persistOnboardingCompletion();
        } catch (error) {
          // The in-memory result still lets the existing user into the app.
          console.warn('Could not save the onboarding migration.', error);
        }
      }

      if (active) {
        setCompleted(resolution.completed);
        setIsLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [db]);

  const complete = useCallback(async () => {
    setCompleted(true);

    try {
      await persistOnboardingCompletion();
    } catch (error) {
      // Storage can be unavailable; do not block the user in this session.
      console.warn('Could not save onboarding completion.', error);
    }
  }, []);

  const value = useMemo(
    () => ({ completed, isLoading, complete }),
    [completed, complete, isLoading]
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  const value = useContext(OnboardingContext);

  if (!value) {
    throw new Error('useOnboarding must be used inside an <OnboardingProvider />');
  }

  return value;
}
