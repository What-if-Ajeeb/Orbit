/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';

import type { ChatMessage } from '@/engine/chat/chat';

jest.setTimeout(30_000);

const mockPush = jest.fn();

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  return {
    __esModule: true,
    default: () => ReactModule.createElement(require('react-native').View, null, null),
    glyphMap: {},
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    background: '#fff', surface: '#fff', surfaceAlt: '#f5f0ea', border: '#e6ded4',
    text: '#241f1b', textMuted: '#6f675f', textFaint: '#a49a90', accent: '#c65f2e',
    accentSoft: '#f8ece5', success: '#2f7a4f', successSoft: '#e9f4ed', warning: '#a86a16',
    warningSoft: '#fbf1dd', blue: '#3567a8', inverse: '#241f1b', onInverse: '#fff',
  };
  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/platform/auth/context', () => ({ useSession: () => ({ user: { id: 1 } }) }));
jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => ({}) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/features/plugins/state/context', () => ({
  usePluginSummary: () => null,
}));
jest.mock('@/features/channels/ui/useChannelPlugins', () => ({
  pluginIcon: () => 'terminal-outline',
}));
jest.mock('@/features/chat/ui/actions/AgentActionCard', () => ({ AgentActionCard: () => null }));
jest.mock('@/features/chat/ui/ToolStatusList', () => ({ ToolStatusList: () => null }));
jest.mock('@/features/tasks/ui/TaskOutputCards', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');
  return {
    ReportPreviewCard: () => ReactModule.createElement(Text, null, 'report'),
    ResearchSummaryCard: () => ReactModule.createElement(Text, null, 'research'),
    TaskResultCard: () => ReactModule.createElement(Text, null, 'result'),
  };
});

const { ChatBubble } = require('@/features/chat/ui/ChatBubble') as typeof import('@/features/chat/ui/ChatBubble');

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 1,
    role: 'assistant',
    content: '#Design — 2 open tasks, 1 approval waiting',
    traces: [],
    artifacts: [],
    createdAt: 1,
    ...overrides,
  } as ChatMessage;
}

describe('ChatBubble status overview chips', () => {
  it('renders tappable channel chips from status overview meta', async () => {
    const view = await render(
      <ChatBubble
        message={message({
          statusOverview: {
            channels: [
              { channelId: 'ch_design', name: 'Design', deepLink: '/channels/ch_design' },
              { channelId: 'ch_ops', name: 'Ops', deepLink: '/channels/ch_ops' },
            ],
          },
        })}
      />
    );

    expect(view.getByText('#Design — 2 open tasks, 1 approval waiting')).toBeTruthy();

    fireEvent.press(view.getByLabelText('Open #Design'));

    expect(mockPush).toHaveBeenCalledWith('/channels/ch_design');
    expect(view.getByLabelText('Open #Ops')).toBeTruthy();
  });

  it('renders no chips without status overview meta', async () => {
    const view = await render(<ChatBubble message={message()} />);

    expect(view.queryByLabelText('Open #Design')).toBeNull();
  });
});
