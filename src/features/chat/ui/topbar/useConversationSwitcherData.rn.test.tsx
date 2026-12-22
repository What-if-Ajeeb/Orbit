import { renderHook } from '@testing-library/react-native';

import type { Channel, Scope } from '@/engine/channels';
import type { Conversation } from '@/engine/chat/chat';

import { useConversationSwitcherData } from './useConversationSwitcherData';

let mockScope: Scope = { kind: 'channel', channelId: 'ch_1' };
const mockChannels = [
  {
    id: 'ch_1',
    name: 'travel',
    purpose: 'Trips and bookings',
    unread: true,
    muted: false,
    archivedAt: null,
    icon: 'map-outline',
    pluginId: null,
  },
  {
    id: 'ch_2',
    name: 'design',
    purpose: null,
    unread: true,
    muted: true,
    archivedAt: null,
    icon: null,
    pluginId: 'orbit.design',
  },
  {
    id: 'ch_3',
    name: 'old',
    unread: false,
    muted: false,
    archivedAt: 5,
    purpose: 'Archived',
    icon: null,
    pluginId: null,
  },
] as unknown as Channel[];

const conversations = [
  { id: 1, title: 'One', channelId: null, messageCount: 1, updatedAt: 10 },
  { id: 2, title: 'Active', channelId: null, messageCount: 2, updatedAt: 40 },
  { id: 3, title: 'Three', channelId: null, messageCount: 1, updatedAt: 30 },
  { id: 4, title: 'Four', channelId: null, messageCount: 1, updatedAt: 20 },
  { id: 5, title: 'Five', channelId: null, messageCount: 1, updatedAt: 5 },
  { id: 6, title: 'Channel chat', channelId: 1, messageCount: 1, updatedAt: 50 },
  { id: 7, title: 'Empty', channelId: null, messageCount: 0, updatedAt: 60 },
] as unknown as Conversation[];

let mockDigests: Record<string, string> = {};

jest.mock('@/features/channels', () => ({
  useChannels: () => ({ channels: mockChannels, sets: [] }),
  useChannelDigests: () => mockDigests,
}));

jest.mock('@/features/navigation', () => ({
  useScope: () => ({
    scope: mockScope,
    setScope: jest.fn(),
    label: 'travel',
    options: [],
    notice: null,
  }),
}));

describe('useConversationSwitcherData', () => {
  it('projects channels, selected state, unread dots and three history rows', async () => {
    mockScope = { kind: 'channel', channelId: 'ch_1' };
    mockDigests = { ch_1: 'ignored digest', ch_2: '1 approval waiting' };
    const { result } = await renderHook(() =>
      useConversationSwitcherData({
        conversations,
        activeId: 2,
        agentName: 'Master Agent',
        modelName: 'Ollama',
      })
    );

    expect(result.current.mainSelected).toBe(false);
    expect(result.current.channels.map((channel) => channel.id)).toEqual(['ch_1', 'ch_2']);
    expect(result.current.channels[0]).toMatchObject({
      selected: true,
      unread: true,
      subtitle: 'Trips and bookings',
    });
    expect(result.current.channels[1]).toMatchObject({
      selected: false,
      unread: false,
      subtitle: '1 approval waiting',
    });
    expect(result.current.history.map((row) => row.id)).toEqual([3, 4, 1]);
    expect(result.current.agentModelLabel).toBe('Master Agent · Ollama');
  });

  it('selects Main when the scope is not a channel', async () => {
    mockScope = { kind: 'everything' };
    const { result } = await renderHook(() =>
      useConversationSwitcherData({
        conversations,
        activeId: null,
        agentName: 'Master Agent',
      })
    );

    expect(result.current.mainSelected).toBe(true);
    expect(result.current.agentModelLabel).toBe('Master Agent');
  });
});
