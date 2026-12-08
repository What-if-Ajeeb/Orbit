/* eslint-disable @typescript-eslint/no-require-imports */
import { render } from '@testing-library/react-native';

import { ChatOptionsMenu } from '@/features/chat/ui/ChatOptionsMenu';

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
    background: '#000',
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f00',
    accentSoft: '#400',
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
  };

  const glass = { border: '#333', fill: '#111' };

  return {
    useAppTheme: () => ({ colors, glass, isLight: false }),
    useStyles: (factory: (theme: { colors: typeof colors; glass: typeof glass }) => unknown) =>
      factory({ colors, glass }),
  };
});

const BASE_PROPS = {
  visible: true,
  canManageConversation: true,
  allowCreatorMode: false,
  creatorMode: false,
  onClose: jest.fn(),
  onRename: jest.fn(),
  onDelete: jest.fn(),
  onNew: jest.fn(),
  onHistory: jest.fn(),
  onModelSettings: jest.fn(),
  onTools: jest.fn(),
  onToggleCreatorMode: jest.fn(),
};

describe('ChatOptionsMenu', () => {
  it('shows conversation switching by default', async () => {
    const view = await render(<ChatOptionsMenu {...BASE_PROPS} />);

    expect(view.getByText('New chat')).toBeTruthy();
    expect(view.getByText('Chat history')).toBeTruthy();
  });

  it('hides conversation switching when disabled', async () => {
    const view = await render(
      <ChatOptionsMenu {...BASE_PROPS} allowConversationSwitching={false} />
    );

    expect(view.queryByText('New chat')).toBeNull();
    expect(view.queryByText('Chat history')).toBeNull();
    expect(view.getByText('AI model')).toBeTruthy();
  });
});
