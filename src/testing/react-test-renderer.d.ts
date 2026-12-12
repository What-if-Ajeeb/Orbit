/**
 * Minimal ambient types for the React 19 test renderer used by Vitest hook
 * tests. The package ships without declarations and only these members are
 * needed here.
 */
declare module 'react-test-renderer' {
  import type { ReactElement } from 'react';

  export type ReactTestRenderer = {
    unmount: () => void;
    update: (element: ReactElement) => void;
    toJSON: () => unknown;
  };

  export function create(element: ReactElement): ReactTestRenderer;
  export function act(callback: () => void): void;
  export function act(callback: () => Promise<void>): Promise<void>;
}
