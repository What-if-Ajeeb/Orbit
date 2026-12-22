import { renderHook } from '@testing-library/react-native';

import type { Channel, Scope } from '@/engine/channels';

import { useScopeChatRedirect } from './useScopeChatRedirect';

const mockNavigate = jest.fn();
let mockScope: Scope = { kind: 'everything' };

jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate }),
}));

jest.mock('@/features/navigation', () => ({
  useScope: () => ({
    scope: mockScope,
    setScope: jest.fn(),
    label: 'Everything',
    options: [],
    notice: null,
  }),
}));

function channel(id: string, overrides: Partial<Channel> = {}): Channel {
  return {
    id,
    userId: 1,
    name: id,
    icon: null,
    purpose: null,
    pluginId: null,
    setId: null,
    position: 0,
    muted: false,
    lastReadAt: null,
    archivedAt: null,
    createdAt: 1,
    conversationId: null,
    unread: false,
    ...overrides,
  };
}

type RedirectProps = { activeChannelId: string | null; channels: Channel[] };

async function renderRedirect(activeChannelId: string | null, channels: Channel[] = []) {
  return renderHook(
    (props: RedirectProps) => useScopeChatRedirect(props),
    { initialProps: { activeChannelId, channels } }
  );
}

describe('useScopeChatRedirect', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockScope = { kind: 'everything' };
  });

  it('does nothing for the Everything scope', async () => {
    await renderRedirect(null, [channel('ch_design')]);

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('opens the channel a channel scope points at', async () => {
    mockScope = { kind: 'channel', channelId: 'ch_design' };

    await renderRedirect(null, [channel('ch_design')]);

    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_design');
  });

  it('opens the last-used channel of a set scope', async () => {
    mockScope = { kind: 'set', setId: 'set_marketing' };

    await renderRedirect(null, [
      channel('ch_old', { setId: 'set_marketing', lastReadAt: 1 }),
      channel('ch_recent', { setId: 'set_marketing', lastReadAt: 9 }),
    ]);

    expect(mockNavigate).toHaveBeenCalledWith('/channels/ch_recent');
  });

  it('stays put for a set with no channels', async () => {
    mockScope = { kind: 'set', setId: 'set_empty' };

    await renderRedirect(null, []);

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('never redirects away from a channel route', async () => {
    mockScope = { kind: 'channel', channelId: 'ch_design' };

    await renderRedirect('ch_design', [channel('ch_design')]);

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('redirects once per scope, not on every render', async () => {
    mockScope = { kind: 'channel', channelId: 'ch_design' };
    const channels = [channel('ch_design')];
    const view = await renderRedirect(null, channels);

    await view.rerender({ activeChannelId: null, channels });

    expect(mockNavigate).toHaveBeenCalledTimes(1);
  });
});
