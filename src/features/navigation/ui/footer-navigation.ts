import type { Href } from 'expo-router';
import { useMemo } from 'react';

import type { Scope } from '@/engine/channels';
import { useChannels } from '@/features/channels';
import {
  BUILT_IN_NAV_DESTINATIONS,
  channelIdFromDestinationId,
} from '@/features/navigation/state/bottom-navigation';
import { useBottomNavigation } from '@/features/navigation/state/bottom-navigation-context';
import { scopeForOption, type ScopeOption } from '@/features/navigation/state/scope';
import { useScope } from '@/features/navigation/state/scope-context';

/**
 * The flat slot shape the footer renders. It accepts both the current
 * `BottomNavSlot` (a `destination` object) and a flat
 * `{ index, destinationId, label, icon, available, channelId }` shape, so the
 * footer UI is not coupled to one state representation.
 */
export type FooterSlot = {
  index: number;
  destinationId: string;
  label: string;
  icon: string;
  available: boolean;
  channelId?: string;
  href?: Href;
};

export type FooterSlotLike = {
  index?: number;
  destinationId?: string;
  label?: string;
  icon?: string;
  available?: boolean;
  channelId?: string;
  href?: Href;
  destination?: {
    id?: string;
    label?: string;
    icon?: string;
    href?: Href;
  };
};

/** Attention dots keyed by destination id (chat, tasks, `channel:<id>`, ...). */
export type FooterDots = Readonly<Record<string, boolean>>;

export type FooterQuickSwitchOption = ScopeOption;

export function normalizeFooterSlot(slot: FooterSlotLike, fallbackIndex: number): FooterSlot {
  const destinationId =
    slot.destinationId ?? slot.destination?.id ?? `slot:${fallbackIndex}`;
  const channelId =
    slot.channelId ?? channelIdFromDestinationId(destinationId) ?? undefined;
  const href =
    slot.href ??
    slot.destination?.href ??
    (channelId
      ? (`/channels/${encodeURIComponent(channelId)}` as Href)
      : BUILT_IN_NAV_DESTINATIONS.find((entry) => entry.id === destinationId)?.href);

  return {
    index: slot.index ?? fallbackIndex,
    destinationId,
    label: slot.label ?? slot.destination?.label ?? destinationId,
    icon: slot.icon ?? slot.destination?.icon ?? 'ellipse-outline',
    available: slot.available ?? true,
    ...(channelId ? { channelId } : {}),
    ...(href ? { href } : {}),
  };
}

export function hrefForFooterSlot(slot: FooterSlot): Href {
  if (slot.href) {
    return slot.href;
  }

  if (slot.channelId) {
    return `/channels/${encodeURIComponent(slot.channelId)}` as Href;
  }

  return BUILT_IN_NAV_DESTINATIONS.find((entry) => entry.id === slot.destinationId)?.href ?? '/';
}

/** Turns a quick-switch option into the stored scope shape. */
export function scopeForQuickSwitchOption(option: FooterQuickSwitchOption): Scope {
  return scopeForOption(option);
}

/**
 * Fallback grouping when the state has not provided its quick-switch list yet:
 * Everything, the last five channels, then the sets.
 */
export function buildQuickSwitchOptions(
  options: readonly ScopeOption[]
): FooterQuickSwitchOption[] {
  const everything = options.filter((option) => option.kind === 'everything');
  const sets = options.filter((option) => option.kind === 'set');
  const channels = options.filter((option) => option.kind === 'channel').slice(-5);

  return [...everything, ...channels, ...sets];
}

export type FooterNavigation = {
  slots: FooterSlot[];
  dots: FooterDots;
  pinnedChannelIds: string[];
  pinChannel: (channelId: string, replaceIndex: number) => void;
  unpinSlot: (index: number) => void;
  quickSwitchOptions: FooterQuickSwitchOption[];
  restoreDefaults: () => void | Promise<void>;
  scope: Scope;
  setScope: (scope: Scope) => void;
};

/**
 * Single adapter between the footer state and the footer UI. It normalizes
 * slots, adds unread dots for pinned channels (the state only reports the three
 * core destinations) and keeps safe fallbacks for partially migrated state.
 */
export function useFooterNavigation(): FooterNavigation {
  const navigation = useBottomNavigation();
  const { channels } = useChannels();
  const { scope, setScope, options } = useScope();

  const slots = useMemo(
    () =>
      navigation.slots.map((slot, index) =>
        normalizeFooterSlot(slot as FooterSlotLike, index)
      ),
    [navigation.slots]
  );

  const dots = useMemo(() => {
    const merged: Record<string, boolean> = { ...navigation.dots };

    for (const slot of slots) {
      if (!slot.channelId) {
        continue;
      }

      const channel = channels.find((entry) => entry.id === slot.channelId);

      if (channel?.unread && !channel.muted) {
        merged[slot.channelId] = true;
      }
    }

    return merged;
  }, [channels, navigation.dots, slots]);

  const quickSwitchOptions = useMemo(
    () => navigation.quickSwitchOptions ?? buildQuickSwitchOptions(options),
    [navigation.quickSwitchOptions, options]
  );

  return {
    slots,
    dots,
    pinnedChannelIds: [...(navigation.pinnedChannelIds ?? [])],
    pinChannel: (channelId, replaceIndex) => {
      void navigation.pinChannel?.(channelId, replaceIndex);
    },
    unpinSlot: (index) => {
      void navigation.unpinSlot?.(index);
    },
    quickSwitchOptions,
    restoreDefaults: navigation.restoreDefaults,
    scope,
    setScope,
  };
}
