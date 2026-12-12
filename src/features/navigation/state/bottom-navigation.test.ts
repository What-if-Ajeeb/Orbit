import { describe, expect, it } from 'vitest';

import type { Channel } from '@/engine/channels/types';
import type { PluginNavigationContribution } from '@/engine/plugins/platform';
import {
  BOTTOM_NAV_DEFAULT_IDS,
  BOTTOM_NAV_SLOT_COUNT,
  buildChannelDestinations,
  buildNavDestinations,
  channelDestinationId,
  channelIdFromDestinationId,
  channelIdFromPath,
  defaultNavSlotPreferences,
  isBottomNavRoute,
  isNavPathActive,
  navIdsFromSlotPreferences,
  normalizeNavIds,
  normalizeNavPath,
  normalizeNavSlotPreferences,
  pinChannelInSlots,
  pinnedChannelIdsFromSlots,
  pluginDestinationId,
  resolveNavSlots,
  unavailableNavIds,
  unpinSlotInSlots,
} from '@/features/navigation/state/bottom-navigation';

function channel(overrides: Partial<Channel> & { id: string; name: string }): Channel {
  return {
    userId: 1,
    icon: null,
    purpose: null,
    pluginId: null,
    setId: null,
    ownerAgentId: null,
    onlyBoundPluginTools: false,
    position: 0,
    muted: false,
    lastReadAt: null,
    archivedAt: null,
    createdAt: 0,
    conversationId: null,
    unread: false,
    ...overrides,
  };
}

const pluginEntry = {
  pluginId: 'com.example.hello-orbit',
  pluginName: 'Hello Orbit',
  trustLevel: 'local',
  id: 'hello-nav',
  label: 'Hello',
  icon: 'sparkles-outline',
  routeId: 'home',
  order: 50,
  path: '/plugin/com.example.hello-orbit?screen=home',
} as unknown as PluginNavigationContribution;

describe('bottom navigation destinations', () => {
  it('uses stable composite IDs and rebuilt hrefs for plugin contributions', () => {
    const destinations = buildNavDestinations([pluginEntry]);
    const plugin = destinations.find(
      (destination) => destination.id === pluginDestinationId('com.example.hello-orbit', 'hello-nav')
    );

    expect(plugin).toMatchObject({
      label: 'Hello',
      icon: 'sparkles-outline',
      href: '/plugin/com.example.hello-orbit?screen=home',
      source: 'plugin',
    });
  });

  it('always resolves exactly three unique slots', () => {
    const destinations = buildNavDestinations([pluginEntry]);
    const slots = resolveNavSlots(
      ['chat', pluginDestinationId('com.example.hello-orbit', 'hello-nav'), 'chat'],
      destinations
    );

    expect(slots).toHaveLength(BOTTOM_NAV_SLOT_COUNT);
    expect(new Set(slots.map((slot) => slot.destination.id)).size).toBe(BOTTOM_NAV_SLOT_COUNT);
    expect(slots[2].destination.id).not.toBe('chat');
  });

  it('falls back for unavailable plugin destinations but keeps the requested ID', () => {
    const saved = ['chat', 'plugin:removed.plugin:gone', 'tasks'];
    const slots = resolveNavSlots(saved, buildNavDestinations());

    expect(slots[1]).toMatchObject({
      requestedId: 'plugin:removed.plugin:gone',
      available: false,
    });
    expect(slots[1].destination.id).not.toBe('plugin:removed.plugin:gone');
    expect(unavailableNavIds(saved, buildNavDestinations())).toEqual([
      'plugin:removed.plugin:gone',
    ]);
  });

  it('normalizes drafts to three unique available IDs', () => {
    const ids = normalizeNavIds(
      ['tasks', 'tasks', 'plugin:removed.plugin:gone'],
      buildNavDestinations()
    );

    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain('plugin:removed.plugin:gone');
  });

  it('matches active paths without query strings', () => {
    expect(isNavPathActive('/chat?t=1', '/chat')).toBe(true);
    expect(isNavPathActive('/projects/1', '/projects')).toBe(true);
    expect(isNavPathActive('/', '/')).toBe(true);
    expect(isNavPathActive('/tasks', '/chat')).toBe(false);
    expect(BOTTOM_NAV_DEFAULT_IDS).toHaveLength(3);
  });
});

describe('channel destinations', () => {
  it('uses the channel:<id> model and skips archived channels', () => {
    const destinations = buildChannelDestinations([
      channel({ id: 'ch_design', name: 'Design', purpose: 'Product work' }),
      channel({ id: 'ch_old', name: 'Old', archivedAt: 5 }),
    ]);

    expect(destinations).toEqual([
      {
        id: 'channel:ch_design',
        label: 'Design',
        icon: 'chatbubbles-outline',
        href: '/channels/ch_design',
        description: 'Product work',
        source: 'channel',
      },
    ]);
    expect(channelIdFromDestinationId('channel:ch_design')).toBe('ch_design');
    expect(channelIdFromDestinationId('chat')).toBeNull();
    expect(channelDestinationId('ch_design')).toBe('channel:ch_design');
  });

  it('resolves a saved channel into a footer slot', () => {
    const channels = [channel({ id: 'ch_design', name: 'Design' })];
    const slots = resolveNavSlots(
      ['chat', 'channel:ch_design', 'tasks'],
      buildNavDestinations([], channels)
    );

    expect(slots[1]).toMatchObject({
      requestedId: 'channel:ch_design',
      available: true,
      destination: { id: 'channel:ch_design', label: 'Design' },
    });
  });

  it('marks an archived or deleted channel unavailable but keeps the requested ID', () => {
    const saved = ['chat', 'channel:ch_gone', 'tasks'];
    const slots = resolveNavSlots(saved, buildNavDestinations([], []));

    expect(slots[1]).toMatchObject({
      requestedId: 'channel:ch_gone',
      available: false,
    });
    expect(slots[1].destination.id).not.toBe('channel:ch_gone');
    expect(unavailableNavIds(saved, buildNavDestinations([], []))).toEqual([
      'channel:ch_gone',
    ]);
    // The footer still renders three usable slots.
    expect(slots.map((slot) => slot.destination.id)).toHaveLength(BOTTOM_NAV_SLOT_COUNT);
  });

  it('reads a channel ID from the channel route', () => {
    expect(channelIdFromPath('/channels/ch_design')).toBe('ch_design');
    expect(channelIdFromPath('/channels/ch%20design?x=1')).toBe('ch design');
    expect(channelIdFromPath('/chat')).toBeNull();
    expect(channelIdFromPath('/channels/')).toBeNull();
  });
});

describe('footer slot preferences', () => {
  it('normalizes a v1 ID list into three slots and keeps later unique IDs', () => {
    expect(navIdsFromSlotPreferences(normalizeNavSlotPreferences(['buddy', 'chat', 'buddy', 'projects']))).toEqual([
      'buddy',
      'chat',
      'projects',
    ]);
    expect(normalizeNavSlotPreferences(null)).toEqual(defaultNavSlotPreferences());
  });

  it('normalizes partial v2 objects and drops duplicate pins', () => {
    const slots = normalizeNavSlotPreferences([
      { coreId: 'buddy', pinnedChannelId: 'ch_1' },
      { coreId: 'buddy', pinnedChannelId: 'ch_1' },
    ]);

    expect(slots).toHaveLength(3);
    expect(slots[0]).toEqual({ coreId: 'buddy', pinnedChannelId: 'ch_1' });
    expect(slots[1].coreId).not.toBe('buddy');
    expect(slots[1].pinnedChannelId).toBeNull();
    expect(new Set(slots.map((slot) => slot.coreId)).size).toBe(3);
  });

  it('pins a channel into one slot while keeping its core destination', () => {
    const pinned = pinChannelInSlots(defaultNavSlotPreferences(), 'ch_design', 0);

    expect(pinned[0]).toEqual({ coreId: 'chat', pinnedChannelId: 'ch_design' });
    expect(navIdsFromSlotPreferences(pinned)).toEqual([
      'channel:ch_design',
      'tasks',
      'make',
    ]);
    expect(pinnedChannelIdsFromSlots(pinned)).toEqual(['ch_design']);
  });

  it('moves a channel that is already pinned instead of duplicating it', () => {
    const once = pinChannelInSlots(defaultNavSlotPreferences(), 'ch_design', 0);
    const moved = pinChannelInSlots(once, 'ch_design', 2);

    expect(pinnedChannelIdsFromSlots(moved)).toEqual(['ch_design']);
    expect(navIdsFromSlotPreferences(moved)).toEqual(['chat', 'tasks', 'channel:ch_design']);
  });

  it('unpins one slot back to its previous core destination', () => {
    const pinned = pinChannelInSlots(defaultNavSlotPreferences(), 'ch_design', 1);

    expect(navIdsFromSlotPreferences(unpinSlotInSlots(pinned, 1))).toEqual([
      'chat',
      'tasks',
      'make',
    ]);
    // Unpinning a slot that has no pin leaves every slot unchanged.
    expect(unpinSlotInSlots(pinned, 2)).toEqual(pinned);
  });
});

describe('bottom navigation footer visibility', () => {
  it.each([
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
  ])('shows the footer on the main screen %s', (pathname) => {
    expect(isBottomNavRoute(pathname)).toBe(true);
  });

  it.each([
    '/chat',
    '/settings',
    '/settings/navigation',
    '/artifact',
    '/agent-action',
    '/task/task-1',
    '/agents/agent-1',
    '/agents/agent-1/tools',
    '/projects/project-1',
    '/plugins/plugin-1',
    '/plugin/plugin-1',
    '/buddy/tree',
    '/permissions',
    '/approvals',
    '/tool-permissions',
  ])('hides the footer on the detail screen %s', (pathname) => {
    expect(isBottomNavRoute(pathname)).toBe(false);
  });

  it('normalizes index routes, trailing slashes and query strings', () => {
    expect(normalizeNavPath('/index')).toBe('/');
    expect(normalizeNavPath('/chat/?n=1')).toBe('/chat');
    expect(isBottomNavRoute('/index')).toBe(true);
    expect(isBottomNavRoute('/chat/?n=1')).toBe(false);
    expect(isBottomNavRoute('/settings?tab=general')).toBe(false);
  });

  it('hides the footer while /chat holds an active conversation', () => {
    expect(isBottomNavRoute('/chat')).toBe(false);
    expect(isBottomNavRoute('/chat', { c: '7' })).toBe(false);
    expect(isBottomNavRoute('/chat', { n: '1' })).toBe(false);
    expect(isBottomNavRoute('/chat', { prompt: 'Explain this' })).toBe(false);
    expect(isBottomNavRoute('/chat', { h: '1' })).toBe(false);
  });
});
