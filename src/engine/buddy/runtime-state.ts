/**
 * Lightweight app-surface flags for Buddy bubble suppression. UI screens update
 * these; the Buddy provider reads them without coupling to React Navigation.
 */

type RuntimeState = {
  typing: boolean;
  voiceActive: boolean;
};

const state: RuntimeState = {
  typing: false,
  voiceActive: false,
};

const listeners = new Set<(state: RuntimeState) => void>();

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener({ ...state });
    } catch {
      // Never block UI state updates.
    }
  }
}

export function setBuddyTyping(typing: boolean): void {
  if (state.typing === typing) return;
  state.typing = typing;
  notify();
}

export function setBuddyVoiceActive(active: boolean): void {
  if (state.voiceActive === active) return;
  state.voiceActive = active;
  notify();
}

export function isBuddyTyping(): boolean {
  return state.typing;
}

export function isBuddyVoiceActive(): boolean {
  return state.voiceActive;
}

export function getBuddyRuntimeState(): RuntimeState {
  return { ...state };
}

export function subscribeBuddyRuntimeState(
  listener: (state: RuntimeState) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetBuddyRuntimeState(): void {
  state.typing = false;
  state.voiceActive = false;
  notify();
}
