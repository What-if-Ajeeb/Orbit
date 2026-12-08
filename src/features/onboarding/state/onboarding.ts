import { getSessionValue, removeSessionValue, setSessionValue } from '@/platform/storage/session-storage';

/**
 * Version the flag so a future flow can use a new key instead of inheriting an
 * old completion. Existing local accounts are migrated separately and are never
 * forced through a new tour.
 */
export const ONBOARDING_VERSION = 1;
export const ONBOARDING_STORAGE_KEY = `orbit.onboarding.v${ONBOARDING_VERSION}`;
export const ONBOARDING_STEP_COUNT = 6;

export type OnboardingResolution = {
  completed: boolean;
  /** Persist completion for an existing account that predates this flow. */
  persistCompletion: boolean;
};

/** Accepts only the exact integer version stored by this module. */
export function parseOnboardingFlag(value: string | null): boolean {
  if (!value) {
    return false;
  }

  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) {
    return false;
  }

  const version = Number(trimmed);
  return Number.isSafeInteger(version) && version >= ONBOARDING_VERSION;
}

/**
 * Fresh installs have no flag and no local account, so they see onboarding.
 * Existing accounts without a flag are migrated silently: they already know the
 * app and must never be blocked by a new first-run flow.
 */
export function resolveOnboardingState(input: {
  storedValue: string | null;
  /** `null` means the account lookup failed; do not trap an existing user. */
  localAccountCount: number | null;
}): OnboardingResolution {
  if (parseOnboardingFlag(input.storedValue)) {
    return { completed: true, persistCompletion: false };
  }

  if (input.localAccountCount === null) {
    return { completed: true, persistCompletion: false };
  }

  if (input.localAccountCount > 0) {
    return { completed: true, persistCompletion: true };
  }

  return { completed: false, persistCompletion: false };
}

export async function loadOnboardingFlag(): Promise<string | null> {
  return getSessionValue(ONBOARDING_STORAGE_KEY);
}

export async function persistOnboardingCompletion(): Promise<void> {
  await setSessionValue(ONBOARDING_STORAGE_KEY, String(ONBOARDING_VERSION));
}

export async function clearOnboardingCompletion(): Promise<void> {
  await removeSessionValue(ONBOARDING_STORAGE_KEY);
}
