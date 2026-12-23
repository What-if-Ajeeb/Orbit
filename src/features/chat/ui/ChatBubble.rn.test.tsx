/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { AgentTask } from '@/engine/agent-runtime/types';
import type { ChatAttachment, ChatMessage } from '@/engine/chat/chat';

jest.setTimeout(30_000);

const mockActionIds: string[] = [];
const mockReportProps: Record<string, unknown>[] = [];
const mockResearchProps: Record<string, unknown>[] = [];
const mockResultProps: Record<string, unknown>[] = [];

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
    background: '#fff',
    surface: '#fff',
    surfaceAlt: '#f5f0ea',
    border: '#e6ded4',
    text: '#241f1b',
    textMuted: '#6f675f',
    textFaint: '#a49a90',
    accent: '#c65f2e',
    accentSoft: '#f8ece5',
    success: '#2f7a4f',
    successSoft: '#e9f4ed',
    warning: '#a86a16',
    warningSoft: '#fbf1dd',
    blue: '#3567a8',
    inverse: '#241f1b',
    onInverse: '#fff',
  };

  return {
    useAppTheme: () => ({ colors, isLight: true }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

jest.mock('@/platform/auth/context', () => {
  const user = { id: 1 };
  return { useSession: () => ({ user }) };
});

jest.mock('expo-sqlite', () => {
  const db = {};
  return { useSQLiteContext: () => db };
});

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/features/chat/ui/actions/AgentActionCard', () => ({
  AgentActionCard: ({ actionId }: { actionId: string }) => {
    mockActionIds.push(actionId);

    return null;
  },
}));

jest.mock('@/features/chat/ui/ToolStatusList', () => ({ ToolStatusList: () => null }));

jest.mock('@/features/tasks/ui/TaskOutputCards', () => {
  const ReactModule = require('react');
  const { Text } = require('react-native');

  return {
    ReportPreviewCard: (props: { artifact: { title: string } }) => {
      mockReportProps.push(props);

      return ReactModule.createElement(Text, null, `Report ${props.artifact.title}`);
    },
    ResearchSummaryCard: (props: { traces: string[] }) => {
      mockResearchProps.push(props);

      return ReactModule.createElement(Text, null, 'Research summary');
    },
    TaskResultCard: (props: { task: { title: string } }) => {
      mockResultProps.push(props);

      return ReactModule.createElement(Text, null, `Task result ${props.task.title}`);
    },
  };
});

const { ChatBubble } = require('@/features/chat/ui/ChatBubble') as typeof import('@/features/chat/ui/ChatBubble');

const task = {
  id: 'task-1',
  title: 'Draft Q3 report',
  status: 'needs_review',
} as AgentTask;

function message(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 1,
    role: 'assistant',
    content: 'Report ready',
    traces: ['Checked sources'],
    artifacts: [{ id: 'artifact-1', title: 'Q3 report', type: 'markdown', version: 2 }],
    createdAt: 1,
    ...overrides,
  };
}

function imageAttachment(): ChatAttachment {
  return {
    id: 'attachment-1',
    name: 'photo.jpg',
    kind: 'image',
    mimeType: 'image/jpeg',
    uri: 'file:///photo.jpg',
    size: 1024,
  };
}

function hasEmptyTextChild(node: unknown): boolean {
  if (Array.isArray(node)) {
    return node.some(hasEmptyTextChild);
  }
  if (!node || typeof node !== 'object') {
    return false;
  }

  const value = node as { props?: { children?: unknown }; children?: unknown };
  const propsChildren = value.props?.children;
  return (
    propsChildren === '' ||
    hasEmptyTextChild(propsChildren) ||
    hasEmptyTextChild(value.children)
  );
}

describe('ChatBubble structured output', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActionIds.length = 0;
    mockReportProps.length = 0;
    mockResearchProps.length = 0;
    mockResultProps.length = 0;
  });

  it('keeps user messages on the right', async () => {
    const user = await render(<ChatBubble message={message({ role: 'user' })} />);
    const userWrap = user.getByText('Report ready').parent?.parent;

    expect(userWrap?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ alignSelf: 'flex-end' })])
    );
  });

  it('keeps agent messages on the left', async () => {
    const agent = await render(<ChatBubble message={message()} />);
    const agentWrap = agent.getByText('Report ready').parent?.parent;

    expect(agentWrap?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ alignSelf: 'flex-start' })])
    );
  });

  it('keeps the assistant name out of the thread and carries it in the a11y label', async () => {
    const view = await render(<ChatBubble message={message()} />);

    expect(view.queryByText('ORBIT')).toBeNull();
    expect(view.queryByLabelText('Orbit reply')).toBeNull();
    expect(view.getByLabelText('Orbit said: Report ready')).toBeTruthy();
  });

  it('puts short assistant replies in a soft bubble', async () => {
    const view = await render(<ChatBubble message={message()} />);
    const bubble = view.getByText('Report ready').parent;
    const style = StyleSheet.flatten(bubble?.props.style);

    expect(style?.backgroundColor).toBe('#f5f0ea');
  });

  it('renders long assistant replies as a document without a bubble fill', async () => {
    const view = await render(<ChatBubble message={message({ content: 'x'.repeat(601) })} />);
    const bubble = view.getByText('x'.repeat(601)).parent;
    const style = StyleSheet.flatten(bubble?.props.style);

    expect(style?.backgroundColor).toBeUndefined();
  });

  it('uses an accent-soft, borderless tail bubble for the user', async () => {
    const view = await render(<ChatBubble message={message({ role: 'user' })} />);
    const bubble = view.getByText('Report ready').parent;
    const style = StyleSheet.flatten(bubble?.props.style);

    expect(style?.backgroundColor).toBe('#f8ece5');
    expect(style?.borderWidth).toBe(0);
    expect(style?.borderBottomRightRadius).toBe(12);
  });

  it('renders report, research and task result cards on task detail', async () => {
    const { getByText } = await render(<ChatBubble message={message()} structured task={task} />);

    expect(getByText('Report Q3 report')).toBeTruthy();
    expect(getByText('Research summary')).toBeTruthy();
    expect(getByText('Task result Draft Q3 report')).toBeTruthy();
    expect(mockReportProps[0]?.artifact).toEqual({
      id: 'artifact-1',
      title: 'Q3 report',
      type: 'markdown',
      version: 2,
    });
    expect(mockResearchProps[0]?.traces).toEqual(['Checked sources']);
    expect(mockResultProps[0]?.task).toBe(task);
  });

  it('renders safe markdown without tap-to-select highlighting', async () => {
    const markdown = message({
      content: '# Heading\nUse **bold** and `code`.\n- first item\n<script>alert(1)</script>',
    });

    const view = await render(<ChatBubble message={markdown} />);

    expect(view.getByText('Heading').props.selectable).toBeFalsy();
    expect(view.getByText('bold')).toBeTruthy();
    expect(view.getByText('code')).toBeTruthy();
    expect(view.getByText('first item')).toBeTruthy();
    expect(view.getByText('<script>alert(1)</script>')).toBeTruthy();
  });

  it.each(['agent_action_propose', 'app_action'])(
    'does not show a verified task badge for %s',
    async (toolName) => {
      const view = await render(
        <ChatBubble
          message={message({
            artifacts: [],
            traces: [],
            agentTaskId: 'task-2',
            agentStatus: 'completed',
            agentVerified: true,
            toolEvents: [
              {
                id: 'tool-1',
                toolName,
                status: 'success',
                startedAt: 1,
                endedAt: 2,
                summary: 'Action card ready',
              },
            ],
          })}
        />
      );

      expect(view.queryByText('Task verified')).toBeNull();
    }
  );

  it('scopes the task badge to the final bubble of a run', async () => {
    const first = await render(
      <ChatBubble
        message={message({
          artifacts: [],
          traces: [],
          agentTaskId: 'task-4',
          agentStatus: 'completed',
          agentVerified: true,
          toolEvents: [
            {
              id: 'tool-4',
              toolName: 'calendar_create',
              status: 'success',
              startedAt: 1,
              endedAt: 2,
              summary: 'Event created',
            },
          ],
        })}
        runPosition="first"
      />
    );

    expect(first.queryByText('Task verified')).toBeNull();
  });

  it('shows a verified task badge after a real tool action', async () => {
    const view = await render(
      <ChatBubble
        message={message({
          artifacts: [],
          traces: [],
          agentTaskId: 'task-3',
          agentStatus: 'completed',
          agentVerified: true,
          toolEvents: [
            {
              id: 'tool-2',
              toolName: 'calendar_create',
              status: 'success',
              startedAt: 1,
              endedAt: 2,
              summary: 'Event created',
            },
          ],
        })}
      />
    );

    expect(view.getByText('Task verified')).toBeTruthy();
  });

  it('renders an attachment-only message without an empty text bubble', async () => {
    const view = await render(
      <ChatBubble
        message={message({
          role: 'user',
          content: '',
          attachments: [imageAttachment()],
          artifacts: [],
          traces: [],
        })}
      />
    );

    expect(view.getByText('photo.jpg')).toBeTruthy();
    expect(view.getByText('Image')).toBeTruthy();
    expect(hasEmptyTextChild(view.toJSON())).toBe(false);
  });

  it('keeps message rows flex-shrinkable so long replies cannot overflow horizontally', async () => {
    const view = await render(<ChatBubble message={message()} />);
    const wrap = view.getByText('Report ready').parent?.parent;

    expect(wrap?.props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ minWidth: 0, flexShrink: 1, maxWidth: '86%' }),
      ])
    );
  });

  it('opens an image attachment in a local full screen viewer', async () => {
    const view = await render(
      <ChatBubble
        message={message({
          role: 'user',
          content: '',
          attachments: [imageAttachment()],
          artifacts: [],
          traces: [],
        })}
      />
    );

    expect(view.queryByLabelText('Full screen image photo.jpg')).toBeNull();
    await act(async () => {
      fireEvent.press(view.getByLabelText('View image attachment photo.jpg'));
    });
    expect(view.getByLabelText('Full screen image photo.jpg')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Close image preview'));
    });
    expect(view.queryByLabelText('Full screen image photo.jpg')).toBeNull();
  });

  it('groups message text and attachments inside one bubble', async () => {
    const view = await render(
      <ChatBubble
        message={message({
          role: 'user',
          content: 'Look at this',
          attachments: [imageAttachment()],
          artifacts: [],
          traces: [],
        })}
      />
    );

    const caption = view.getByText('Look at this');
    const attachmentName = view.getByText('photo.jpg');
    const bubble = caption.parent;

    expect(StyleSheet.flatten(bubble?.props.style)).toEqual(
      expect.objectContaining({
        backgroundColor: expect.any(String),
        gap: expect.any(Number),
      })
    );
    expect(attachmentName.parent?.parent?.parent?.parent).toBe(bubble);
  });

  it('marks interrupted replies as partial', async () => {
    const view = await render(<ChatBubble message={message({ interrupted: true })} />);
    expect(view.getByText('Stopped early — this is a partial reply.')).toBeTruthy();
  });

  it('reuses the exact-payload approval card for proposed actions', async () => {
    const proposed = message({
      toolEvents: [
        {
          id: 'event-1',
          toolName: 'agent_action_propose',
          status: 'success',
          startedAt: 1,
          summary: 'Proposed email',
          detail: JSON.stringify({ ok: true, actionId: 'action_1234567890_AbCd' }),
        },
      ],
    });

    const { getByText } = await render(<ChatBubble message={proposed} structured task={task} />);

    expect(getByText('Approval request — exact payload')).toBeTruthy();
    expect(mockActionIds).toEqual(['action_1234567890_AbCd']);
  });

  it('reuses the approval card id from the prepared-action trace', async () => {
    const proposed = message({
      traces: ['Action card ready · action_1764900000000_abcd1234'],
      toolEvents: [],
    });

    const { getByText } = await render(<ChatBubble message={proposed} structured task={task} />);

    expect(getByText('Approval request — exact payload')).toBeTruthy();
    expect(mockActionIds).toEqual(['action_1764900000000_abcd1234']);
  });

  it('renders the same approval card for an app hand-off', async () => {
    const proposed = message({
      toolEvents: [
        {
          id: 'event-app',
          toolName: 'app_action',
          status: 'success',
          startedAt: 1,
          summary: 'Using “WhatsApp”',
          detail: 'App action card ready · action_1764900000000_efgh5678',
        },
      ],
    });

    const { getByText } = await render(<ChatBubble message={proposed} structured task={task} />);

    expect(getByText('Approval request — exact payload')).toBeTruthy();
    expect(mockActionIds).toEqual(['action_1764900000000_efgh5678']);
  });
});
