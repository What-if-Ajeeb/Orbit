import type { Href } from 'expo-router';

import type { Channel } from '@/engine/channels/types';
import type { PluginNavigationContribution } from '@/engine/plugins/platform';

export const BOTTOM_NAV_SLOT_COUNT = 3;

/**
 * Stable IDs. Display labels are never persisted, so renaming a screen does not
 * invalidate a user's configuration.
 */
export const BOTTOM_NAV_DEFAULT_IDS = ['chat', 'tasks', 'make'] as const;

export type BottomNavDestination = {
  id: string;
  label: string;
  icon: string;
  href: Href;
  description: string;
  source: 'builtin' | 'channel' | 'plugin';
};

export type BottomNavSlot = {
  index: number;
  /** The persisted ID, which may point to a plugin that is no longer available. */
  requestedId: string | null;
  destination: BottomNavDestination;
  available: boolean;
};

/**
 * Built-in destinations mirror the screens registered in the app layout. Plugin
 * destinations are added separately from the live registry snapshot, never from
 * a duplicated static list.
 */
export const BUILT_IN_NAV_DESTINATIONS: BottomNavDestination[] = [
  {
    id: 'chat',
    label: 'Chats',
    icon: 'chatbubbles-outline',
    href: '/chat',
    description: 'Conversations and topic channels',
    source: 'builtin',
  },
  {
    id: 'tasks',
    label: 'Tasks',
    icon: 'checkbox-outline',
    href: '/tasks',
    description: 'Your task list',
    source: 'builtin',
  },
  {
    id: 'make',
    label: 'Make',
    icon: 'flash-outline',
    href: '/make',
    description: 'Editable deliverables and templates',
    source: 'builtin',
  },
  {
    id: 'today',
    label: 'Today',
    icon: 'planet-outline',
    href: '/',
    description: 'Home and overview',
    source: 'builtin',
  },
  {
    id: 'buddy',
    label: 'Buddy',
    icon: 'paw-outline',
    href: '/buddy',
    description: 'Your companion',
    source: 'builtin',
  },
  {
    id: 'projects',
    label: 'Projects',
    icon: 'briefcase-outline',
    href: '/projects',
    description: 'Workspace overview',
    source: 'builtin',
  },
  {
    id: 'plugins',
    label: 'Plugins',
    icon: 'extension-puzzle-outline',
    href: '/plugins',
    description: 'Installed plugins',
    source: 'builtin',
  },
  {
    id: 'marketplace',
    label: 'Marketplace',
    icon: 'storefront-outline',
    href: '/marketplace',
    description: 'Discover plugins',
    source: 'builtin',
  },
  {
    id: 'agents',
    label: 'AI Agents',
    icon: 'people-outline',
    href: '/agents',
    description: 'Individual agents',
    source: 'builtin',
  },
  {
    id: 'conversations',
    label: 'Conversations',
    icon: 'chatbubble-outline',
    href: '/conversations',
    description: 'Full chat history',
    source: 'builtin',
  },
  {
    id: 'connections',
    label: 'Connections',
    icon: 'cloud-outline',
    href: '/connections',
    description: 'Connected tools',
    source: 'builtin',
  },
  {
    id: 'artifacts',
    label: 'Artifacts',
    icon: 'cube-outline',
    href: '/artifacts',
    description: 'Saved outputs',
    source: 'builtin',
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: 'settings-outline',
    href: '/settings',
    description: 'App settings',
    source: 'builtin',
  },
];

/** Plugin nav entry IDs are only unique inside a plugin, so the slug is included. */
export function pluginDestinationId(pluginId: string, entryId: string): string {
  return `plugin:${pluginId}:${entryId}`;
}

/** Channel destinations reuse the persisted-ID model: `channel:<channelId>`. */
export const CHANNEL_DESTINATION_PREFIX = 'channel:';
export const NAV_DESTINATION_ID_MAX_LENGTH = 160;

export function channelDestinationId(channelId: string): string {
  return `${CHANNEL_DESTINATION_PREFIX}${channelId}`;
}

/** Returns the channel ID for a channel destination, or null for any other ID. */
export function channelIdFromDestinationId(id: string): string | null {
  if (!id.startsWith(CHANNEL_DESTINATION_PREFIX)) {
    return null;
  }

  const channelId = id.slice(CHANNEL_DESTINATION_PREFIX.length).trim();

  return channelId && channelId.length <= NAV_DESTINATION_ID_MAX_LENGTH ? channelId : null;
}

/** Archived channels are intentionally absent: a saved pin then becomes unavailable. */
export function buildChannelDestinations(
  channels: readonly Channel[]
): BottomNavDestination[] {
  return channels
    .filter((channel) => channel.archivedAt === null)
    .map((channel) => ({
      id: channelDestinationId(channel.id),
      label: channel.name,
      icon: channel.icon ?? 'chatbubbles-outline',
      href: `/channels/${encodeURIComponent(channel.id)}` as Href,
      description: channel.purpose ?? 'Channel conversation',
      source: 'channel' as const,
    }));
}

export function buildNavDestinations(
  pluginNavigation: readonly PluginNavigationContribution[] = [],
  channels: readonly Channel[] = []
): BottomNavDestination[] {
  const pluginDestinations = pluginNavigation.map((entry) => ({
    id: pluginDestinationId(entry.pluginId, entry.id),
    label: entry.label,
    icon: entry.icon,
    href: `/plugin/${encodeURIComponent(entry.pluginId)}?screen=${encodeURIComponent(
      entry.routeId
    )}` as Href,
    description: `${entry.pluginName} plugin`,
    source: 'plugin' as const,
  }));

  return [
    ...BUILT_IN_NAV_DESTINATIONS,
    ...buildChannelDestinations(channels),
    ...pluginDestinations,
  ];
}

/**
 * Returns exactly three slots. An unavailable or duplicated saved ID falls back
 * to the default for that slot, then to any unused destination. The original
 * requested ID is preserved so Settings can ask the user to choose a replacement.
 */
export function resolveNavSlots(
  savedIds: readonly string[],
  destinations: readonly BottomNavDestination[]
): BottomNavSlot[] {
  const byId = new Map(destinations.map((destination) => [destination.id, destination]));
  const used = new Set<string>();

  const fallbackFor = (index: number): BottomNavDestination => {
    const preferred = [BOTTOM_NAV_DEFAULT_IDS[index], ...BOTTOM_NAV_DEFAULT_IDS];

    for (const id of preferred) {
      const destination = id ? byId.get(id) : undefined;

      if (destination && !used.has(destination.id)) {
        return destination;
      }
    }

    const unused = destinations.find((destination) => !used.has(destination.id));
    return unused ?? BUILT_IN_NAV_DESTINATIONS[0];
  };

  return Array.from({ length: BOTTOM_NAV_SLOT_COUNT }, (_, index) => {
    const requestedId = savedIds[index] ?? BOTTOM_NAV_DEFAULT_IDS[index] ?? null;
    const requested = requestedId ? byId.get(requestedId) : undefined;
    const available = Boolean(requested) && !used.has(requestedId ?? '');
    const destination = available && requested ? requested : fallbackFor(index);

    used.add(destination.id);

    return { index, requestedId, destination, available };
  });
}

/** Normalizes a draft to exactly three unique, currently available IDs. */
export function normalizeNavIds(
  ids: readonly string[],
  destinations: readonly BottomNavDestination[]
): string[] {
  return resolveNavSlots(ids, destinations).map((slot) => slot.destination.id);
}

export function unavailableNavIds(
  savedIds: readonly string[],
  destinations: readonly BottomNavDestination[]
): string[] {
  const available = new Set(destinations.map((destination) => destination.id));
  return savedIds.filter((id) => !available.has(id));
}

/**
 * One footer slot. `coreId` is the destination restored when a pinned channel
 * is unpinned; `pinnedChannelId` temporarily replaces it. Storing both means an
 * unpin never depends on what happened to be resolved while the pin was active.
 */
export type BottomNavSlotPreference = {
  coreId: string;
  pinnedChannelId: string | null;
};

function cleanNavId(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed && trimmed.length <= NAV_DESTINATION_ID_MAX_LENGTH ? trimmed : null;
}

function defaultCoreId(index: number, used: ReadonlySet<string>): string {
  const preferred = [BOTTOM_NAV_DEFAULT_IDS[index], ...BOTTOM_NAV_DEFAULT_IDS];

  for (const id of preferred) {
    if (id && !used.has(id)) {
      return id;
    }
  }

  for (const destination of BUILT_IN_NAV_DESTINATIONS) {
    if (!used.has(destination.id)) {
      return destination.id;
    }
  }

  return BOTTOM_NAV_DEFAULT_IDS[index] ?? BOTTOM_NAV_DEFAULT_IDS[0];
}

function collapseLegacyIds(entries: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];

  for (const candidate of entries) {
    const id = cleanNavId(candidate);

    if (!id || seen.has(id)) {
      continue;
    }

    seen.add(id);
    ids.push(id);

    if (ids.length >= BOTTOM_NAV_SLOT_COUNT) {
      break;
    }
  }

  return ids;
}

/**
 * Accepts v1 arrays (`['chat', 'channel:ch_1', ...]`), v2 slot objects and
 * partial/garbage data. The result is always exactly three unique slots: a
 * duplicated or malformed entry falls back to the positional core default.
 */
export function normalizeNavSlotPreferences(value: unknown): BottomNavSlotPreference[] {
  const rawEntries: unknown[] = Array.isArray(value) ? value : [];
  // A v1 value is a flat ID list: keep the first three unique IDs, exactly like
  // the old normalizer, so a duplicate does not hide a later valid entry.
  const legacyOnly = rawEntries.every(
    (entry) => typeof entry !== 'object' || entry === null
  );
  const entries = legacyOnly ? collapseLegacyIds(rawEntries) : rawEntries;
  const usedCore = new Set<string>();
  const usedPinned = new Set<string>();
  const slots: BottomNavSlotPreference[] = [];

  for (let index = 0; index < BOTTOM_NAV_SLOT_COUNT; index += 1) {
    const entry = entries[index];
    let coreId: string | null = null;
    let pinnedChannelId: string | null = null;

    if (typeof entry === 'string') {
      const id = cleanNavId(entry);
      const channelId = id ? channelIdFromDestinationId(id) : null;

      if (channelId) {
        pinnedChannelId = channelId;
      } else if (id) {
        coreId = id;
      }
    } else if (entry && typeof entry === 'object') {
      const record = entry as { coreId?: unknown; pinnedChannelId?: unknown };
      const storedCore = cleanNavId(record.coreId);
      const coreChannelId = storedCore ? channelIdFromDestinationId(storedCore) : null;

      // Tolerate a full `channel:` destination id stored in the core field.
      if (coreChannelId) {
        pinnedChannelId = cleanNavId(record.pinnedChannelId) ?? coreChannelId;
      } else {
        coreId = storedCore;
        pinnedChannelId = cleanNavId(record.pinnedChannelId);
      }
    }

    if (coreId && usedCore.has(coreId)) {
      coreId = null;
    }

    if (pinnedChannelId && usedPinned.has(pinnedChannelId)) {
      pinnedChannelId = null;
    }

    if (!coreId) {
      coreId = defaultCoreId(index, usedCore);
    }

    usedCore.add(coreId);

    if (pinnedChannelId) {
      usedPinned.add(pinnedChannelId);
    }

    slots.push({ coreId, pinnedChannelId });
  }

  return slots;
}

export function defaultNavSlotPreferences(): BottomNavSlotPreference[] {
  return BOTTOM_NAV_DEFAULT_IDS.map((coreId) => ({ coreId, pinnedChannelId: null }));
}

/** The destination ID a slot currently shows (the pin wins over the core). */
export function visibleNavId(slot: BottomNavSlotPreference): string {
  return slot.pinnedChannelId
    ? channelDestinationId(slot.pinnedChannelId)
    : slot.coreId;
}

export function navIdsFromSlotPreferences(
  slots: readonly BottomNavSlotPreference[]
): string[] {
  return normalizeNavSlotPreferences(slots).map(visibleNavId);
}

export function slotPreferencesFromNavIds(
  ids: readonly string[]
): BottomNavSlotPreference[] {
  return normalizeNavSlotPreferences(ids);
}

/**
 * Pins a channel into one slot. If the channel was pinned elsewhere it moves
 * instead of appearing twice, and the previous core destination is kept.
 */
export function pinChannelInSlots(
  slots: readonly BottomNavSlotPreference[],
  channelId: string,
  replaceIndex: number
): BottomNavSlotPreference[] {
  const normalizedChannelId = cleanNavId(channelId);
  const current = normalizeNavSlotPreferences(slots);

  if (
    !normalizedChannelId ||
    replaceIndex < 0 ||
    replaceIndex >= BOTTOM_NAV_SLOT_COUNT
  ) {
    return current;
  }

  return current.map((slot, index) => {
    if (index === replaceIndex) {
      return { ...slot, pinnedChannelId: normalizedChannelId };
    }

    return slot.pinnedChannelId === normalizedChannelId
      ? { ...slot, pinnedChannelId: null }
      : slot;
  });
}

/** Removes the pin from one slot, restoring the core destination kept there. */
export function unpinSlotInSlots(
  slots: readonly BottomNavSlotPreference[],
  index: number
): BottomNavSlotPreference[] {
  const current = normalizeNavSlotPreferences(slots);

  if (index < 0 || index >= BOTTOM_NAV_SLOT_COUNT) {
    return current;
  }

  return current.map((slot, slotIndex) =>
    slotIndex === index ? { ...slot, pinnedChannelId: null } : slot
  );
}

export function pinnedChannelIdsFromSlots(
  slots: readonly BottomNavSlotPreference[]
): string[] {
  return normalizeNavSlotPreferences(slots)
    .map((slot) => slot.pinnedChannelId)
    .filter((channelId): channelId is string => Boolean(channelId));
}

/** `/channels/<id>` is the canonical channel route tracked as a recent open. */
export function channelIdFromPath(pathname: string): string | null {
  const match = /^\/channels\/([^/?#]+)/.exec(pathname);

  if (!match?.[1]) {
    return null;
  }

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * Route metadata for the floating footer. Only the file-backed top-level
 * screens are listed; every other route (details, settings, approval flows and
 * plugin configuration) is intentionally hidden. This is an exact match, so a
 * new screen never inherits the footer by accident.
 */
export const BOTTOM_NAV_VISIBLE_ROUTES: ReadonlySet<string> = new Set([
  '/',
  '/tasks',
  '/make',
  '/workflows',
  '/marketplace',
  '/projects',
  '/conversations',
  '/connections',
  '/agents',
  '/plugins',
  '/artifacts',
  '/buddy',
]);

/** Expo Router pathnames are already normalized, but deep links can still vary. */
export function normalizeNavPath(pathname: string): string {
  const withoutQuery = pathname.split('?')[0] ?? '/';
  const trimmed = withoutQuery.replace(/\/+$/, '');

  if (!trimmed) {
    return '/';
  }

  return trimmed === '/index' ? '/' : trimmed;
}

/** Chat state lives in search params because `/chat` hosts every conversation. */
export type BottomNavChatParams = {
  c?: string | string[];
  n?: string | string[];
  prompt?: string | string[];
  h?: string | string[];
};

function hasChatParam(value: string | string[] | undefined): boolean {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === 'string' && first.trim().length > 0;
}

export function isBottomNavRoute(pathname: string, params?: BottomNavChatParams): boolean {
  const path = normalizeNavPath(pathname);

  if (!BOTTOM_NAV_VISIBLE_ROUTES.has(path)) {
    return false;
  }

  // The cache-buster `t` is deliberately ignored: only conversation, new-chat,
  // prompt and history params mean the user is focused inside the chat.
  if (
    path === '/chat' &&
    (hasChatParam(params?.c) ||
      hasChatParam(params?.n) ||
      hasChatParam(params?.prompt) ||
      hasChatParam(params?.h))
  ) {
    return false;
  }

  return true;
}

/** Compares a destination href with the current pathname without query params. */
export function isNavPathActive(pathname: string, href: Href): boolean {
  const target = String(href).split('?')[0];
  const current = pathname.split('?')[0];

  if (target === '/') {
    return current === '/' || current === '/index';
  }

  return current === target || current.startsWith(`${target}/`);
}
