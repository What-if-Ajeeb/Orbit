import {
  EVERYTHING_SCOPE,
  normalizeScope,
  type Channel,
  type ChannelSet,
  type Scope,
} from '@/engine/channels';

/** The implicit all-channels option; stored sets may never use this id. */
export const EVERYTHING_OPTION_ID = 'everything';

export type ScopeOption = {
  id: string;
  label: string;
  kind: Scope['kind'];
};

export type ScopeSnapshot = {
  sets: readonly ChannelSet[];
  channels: readonly Channel[];
};

export type ScopeResolution = {
  scope: Scope;
  notice: string | null;
};

/** Stored JSON is untrusted: malformed or unknown shapes restore Everything. */
export function parseStoredScope(raw: string | null | undefined): Scope {
  if (!raw) {
    return EVERYTHING_SCOPE;
  }

  try {
    return normalizeScope(JSON.parse(raw));
  } catch {
    return EVERYTHING_SCOPE;
  }
}

export function serializeScope(scope: Scope): string {
  return JSON.stringify(normalizeScope(scope));
}

/** Everything first, then sets, then channels in their stored order. */
export function buildScopeOptions(snapshot: ScopeSnapshot): ScopeOption[] {
  return [
    { id: EVERYTHING_OPTION_ID, label: 'Everything', kind: 'everything' },
    ...snapshot.sets.map((set) => ({ id: set.id, label: set.name, kind: 'set' as const })),
    ...snapshot.channels.map((channel) => ({
      id: channel.id,
      label: channel.name,
      kind: 'channel' as const,
    })),
  ];
}

export const QUICK_SWITCH_CHANNEL_LIMIT = 5;

/**
 * Footer quick switch: Everything, the last five opened channels (newest
 * first, only channels that still exist), then the sets. It reuses the same
 * option shape as the scope picker so both surfaces stay in sync.
 */
export function buildQuickSwitchOptions(
  snapshot: ScopeSnapshot,
  recentChannelIds: readonly string[]
): ScopeOption[] {
  const channelsById = new Map(
    snapshot.channels.map((channel) => [channel.id, channel])
  );
  const seen = new Set<string>();
  const recentOptions: ScopeOption[] = [];

  for (const id of recentChannelIds) {
    if (seen.has(id)) {
      continue;
    }

    seen.add(id);
    const channel = channelsById.get(id);

    if (!channel) {
      continue;
    }

    recentOptions.push({ id: channel.id, label: channel.name, kind: 'channel' });

    if (recentOptions.length >= QUICK_SWITCH_CHANNEL_LIMIT) {
      break;
    }
  }

  return [
    { id: EVERYTHING_OPTION_ID, label: 'Everything', kind: 'everything' },
    ...recentOptions,
    ...snapshot.sets.map((set) => ({ id: set.id, label: set.name, kind: 'set' as const })),
  ];
}

/** Turns a quick-switch/scope option back into the stored scope shape. */
export function scopeForOption(option: ScopeOption): Scope {
  if (option.kind === 'set') {
    return { kind: 'set', setId: option.id };
  }

  if (option.kind === 'channel') {
    return { kind: 'channel', channelId: option.id };
  }

  return { kind: 'everything' };
}

export function scopeLabel(scope: Scope, snapshot: ScopeSnapshot): string {
  if (scope.kind === 'set') {
    return snapshot.sets.find((set) => set.id === scope.setId)?.name ?? 'Everything';
  }

  if (scope.kind === 'channel') {
    return (
      snapshot.channels.find((channel) => channel.id === scope.channelId)?.name ??
      'Everything'
    );
  }

  return 'Everything';
}

/**
 * A scope whose set or channel was archived/deleted resolves to Everything
 * with a short notice. Active lists only contain live rows, so a missing id is
 * exactly the archived/deleted case.
 */
export function resolveScopeAvailability(
  scope: Scope,
  snapshot: ScopeSnapshot
): ScopeResolution {
  const normalized = normalizeScope(scope);

  if (
    normalized.kind === 'set' &&
    !snapshot.sets.some((set) => set.id === normalized.setId)
  ) {
    return {
      scope: EVERYTHING_SCOPE,
      notice: 'That set is no longer available. Showing Everything.',
    };
  }

  if (
    normalized.kind === 'channel' &&
    !snapshot.channels.some((channel) => channel.id === normalized.channelId)
  ) {
    return {
      scope: EVERYTHING_SCOPE,
      notice: 'That channel is no longer available. Showing Everything.',
    };
  }

  return { scope: normalized, notice: null };
}
