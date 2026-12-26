import { useEffect, type PropsWithChildren } from 'react';

import type { AppContextResult } from '@/engine/harness/spine/context';

export type { AppContextResult };

let promise: Promise<AppContextResult> | null = null;
let current: AppContextResult | null = null;

function ensureOrbitSpine(): Promise<AppContextResult> {
  promise ??= import('@/engine/harness/spine/context').then(({ mountOrbitSpine }) =>
    mountOrbitSpine().then((result) => {
      current = result;
      return result;
    })
  );
  return promise;
}

export function useAppContext(): AppContextResult | null {
  return current;
}

/**
 * Mounts the Orbit plugin spine once for the app lifetime. Mount this inside
 * the root layout; services are disposable via their fibers for tests.
 *
 * The engine graph is imported after mount so first paint does not wait for
 * Cordis and the agent services to evaluate.
 */
export function HarnessProvider({ children }: PropsWithChildren) {
  useEffect(() => {
    const timer = setTimeout(() => {
      void ensureOrbitSpine().catch((error) => {
        console.warn('Failed to mount the Orbit harness spine.', error);
      });
    }, 0);

    return () => clearTimeout(timer);
  }, []);

  return children;
}
