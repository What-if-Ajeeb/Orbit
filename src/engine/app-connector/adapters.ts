import type { AppActionInput, AppActionKind, AppAdapter, IntentCandidate } from './types';

const adapters = new Map<string, AppAdapter[]>();

/**
 * Registers a structured adapter for an app that exposes a real API. Adapters
 * are consulted before Android intents, so an MCP plugin or connection tool can
 * own an action without changing the router.
 */
export function registerAppAdapter(adapter: AppAdapter): void {
  const current = adapters.get(adapter.packageName) ?? [];
  adapters.set(adapter.packageName, [...current.filter((item) => item !== adapter), adapter]);
}

export function listAppAdapters(packageName: string): AppAdapter[] {
  return [...(adapters.get(packageName) ?? [])];
}

export function clearAppAdapters(): void {
  adapters.clear();
}

/** First adapter that supports the action and can build a candidate wins. */
export function adapterCandidate(
  packageName: string,
  input: AppActionInput
): { adapter: AppAdapter; candidate: IntentCandidate } | null {
  for (const adapter of listAppAdapters(packageName)) {
    if (!adapter.supports(input.action as AppActionKind)) {
      continue;
    }

    const candidate = adapter.build(input);
    if (candidate) {
      return { adapter, candidate };
    }
  }

  return null;
}
