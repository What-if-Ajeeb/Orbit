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
  usePluginSummary: (pluginId: string) =>
    pluginId === 'ci.plugin'
      ? { manifest: { pluginId, name: 'CI Bot', icon: 'terminal-outline' } }
      : null,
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
    content: 'Release 42 is ready.',
    traces: [],
    artifacts: [],
    createdAt: 1,
    ...overrides,
  } as ChatMessage;
}

describe('ChatBubble plugin posts', () => {
  it('renders a badge, title and plain text body', async () => {
    const view = await render(
      <ChatBubble
        message={message({
          kind: 'plugin_post',
          pluginId: 'ci.plugin',
          pluginPost: { title: 'Build finished', url: null },
          content: '**not markdown** and [not](a link)',
        })}
      />
    );

    expect(view.getByText('CI Bot')).toBeTruthy();
    expect(view.getByText('Plugin post')).toBeTruthy();
    expect(view.getByText('Build finished')).toBeTruthy();
    expect(view.getByText('**not markdown** and [not](a link)')).toBeTruthy();
    expect(view.queryByText('Open CI Bot')).toBeNull();
  });

  it('opens the plugin home route from the post link', async () => {
    const view = await render(
      <ChatBubble
        message={message({
          kind: 'plugin_post',
          pluginId: 'ci.plugin',
          pluginPost: {
            title: 'Build finished',
            url: '/plugin/ci.plugin?screen=builds',
          },
        })}
      />
    );

    fireEvent.press(view.getByText('Open CI Bot'));
    expect(mockPush).toHaveBeenCalledWith('/plugin/ci.plugin?screen=builds');
  });
});
