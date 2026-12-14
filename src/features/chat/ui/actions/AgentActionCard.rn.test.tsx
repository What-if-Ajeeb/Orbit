/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { AgentActionCard } from '@/features/chat/ui/actions/AgentActionCard';
import * as actionService from '@/engine/agent-actions/service';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
jest.setTimeout(30_000);

const mockPush = jest.fn();

jest.mock('@/engine/agent-actions/service', () => ({
  getAgentAction: jest.fn(),
  requestActionApproval: jest.fn(),
  approveAction: jest.fn(),
  executeAction: jest.fn(),
  confirmAndExecuteAction: jest.fn(),
  cancelAction: jest.fn(),
  rejectAction: jest.fn(),
  editAction: jest.fn(),
}));

jest.mock('expo-router', () => {
  const ReactModule = require('react');

  return {
    useFocusEffect: (callback: () => void | (() => void)) => {
      ReactModule.useEffect(callback, []);
    },
    useRouter: () => ({ push: mockPush, back: jest.fn() }),
  };
});

jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => ({}),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: { id: 7, name: 'Test User' } }),
}));

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, {
      glyphMap: new Proxy({}, { get: () => true }),
    }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    accentSoft: '#420',
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
    blue: '#08f',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

const BASE_ACTION = {
  id: 'action_file',
  userId: 7,
  conversationId: 42,
  agentId: 'agent-1',
  agentName: 'Test Agent',
  kind: 'file',
  toolName: 'file_trash',
  status: 'draft' as const,
  title: 'Trash file /tmp/report.txt',
  target: '/tmp/report.txt',
  lines: ['Operation: trash', 'Path: /tmp/report.txt'],
  payload: {
    operation: 'trash',
    path: '/tmp/report.txt',
  },
  toolArgs: {
    path: '/tmp/report.txt',
  },
  fingerprint: 'fp-1',
  permissionRequestId: null,
  risk: 'high' as const,
  category: 'file_write' as const,
  approvalFingerprint: null,
  approvedAt: null,
  result: null,
  error: null,
  trace: null,
  createdAt: 1,
  updatedAt: 1,
};

const MEETING_ACTION = {
  ...BASE_ACTION,
  id: 'action_meeting',
  kind: 'calendar',
  toolName: 'calendar_create',
  title: 'Create event Meeting',
  target: 'Meeting',
  lines: ['Start: 2026-12-05T17:00:00.000Z', 'End: 2026-12-05T18:00:00.000Z'],
  payload: {
    title: 'Meeting',
    start: '2026-12-05T17:00:00.000Z',
    end: '2026-12-05T18:00:00.000Z',
    location: 'Google Meet',
    notes: 'Project sync',
  },
  toolArgs: {
    title: 'Meeting',
    start: '2026-12-05T17:00:00.000Z',
    end: '2026-12-05T18:00:00.000Z',
    location: 'Google Meet',
    notes: 'Project sync',
  },
};

const EMAIL_ACTION = {
  ...BASE_ACTION,
  id: 'action_email',
  kind: 'email',
  toolName: 'google_gmail_send',
  title: 'Send email to person@example.com',
  target: 'person@example.com',
  lines: ['Subject: Meeting invite: Meeting', 'Body: 80 characters'],
  payload: {
    to: 'person@example.com',
    subject: 'Meeting invite: Meeting',
    body: 'Hi,\n\nYou are invited to a meeting.\n\nMeeting ID: cal_123',
  },
  toolArgs: {
    to: 'person@example.com',
    subject: 'Meeting invite: Meeting',
    body: 'Hi,\n\nYou are invited to a meeting.\n\nMeeting ID: cal_123',
  },
};

describe('AgentActionCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    actionService.getAgentAction.mockResolvedValue(BASE_ACTION);
  });

  it('shows the exact target and payload before any approval', async () => {
    const view = await render(<AgentActionCard actionId="action_file" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    expect(view.getByText('Operation')).toBeTruthy();
    expect(view.getByText('trash')).toBeTruthy();
    expect(view.getByLabelText('Request approval for this exact action')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Expand action details'));
    });
    expect(view.getByText('Exact target')).toBeTruthy();
    expect(view.getByText('Exact payload')).toBeTruthy();
  });

  it('shows a calm message without Retry when the outcome is unknown', async () => {
    actionService.getAgentAction.mockResolvedValue({
      ...BASE_ACTION,
      status: 'failed',
      error: 'Network unavailable',
    });
    const view = await render(<AgentActionCard actionId="action_file" />);

    await waitFor(() =>
      expect(
        view.getByText('Could not confirm. Check the action details before trying again.')
      ).toBeTruthy()
    );
    expect(view.queryByLabelText('Retry')).toBeNull();
  });

  it('requests approval only after an explicit tap', async () => {
    const view = await render(<AgentActionCard actionId="action_file" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Request approval for this exact action'));
    });

    await waitFor(() =>
      expect(actionService.requestActionApproval).toHaveBeenCalledWith({}, 'action_file', 7)
    );
  });

  it('requires a second explicit tap to execute an approved action', async () => {
    actionService.getAgentAction.mockResolvedValue({
      ...BASE_ACTION,
      status: 'approved',
      approvalFingerprint: 'fp-1',
      approvedAt: 2,
    });
    const view = await render(<AgentActionCard actionId="action_file" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    expect(view.getByText('Approved — not executed')).toBeTruthy();
    expect(view.getByLabelText('Execute the approved action')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Execute the approved action'));
    });

    await waitFor(() =>
      expect(actionService.executeAction).toHaveBeenCalledWith({}, 'action_file', 7)
    );
  });

  it('opens the payload editor and routes to full details', async () => {
    const view = await render(<AgentActionCard actionId="action_file" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Expand action details'));
    });
    await act(async () => {
      fireEvent.press(view.getByLabelText('Edit payload'));
    });
    await act(async () => {
      fireEvent.press(view.getByText('Open full action details'));
    });
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/agent-action',
      params: { id: 'action_file' },
    });
  });
});

describe('meeting action presentation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    actionService.getAgentAction.mockResolvedValue(MEETING_ACTION);
  });

  it('renders the meeting details with Edit and Add to Calendar', async () => {
    const view = await render(<AgentActionCard actionId="action_meeting" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    expect(view.getAllByText('Meeting').length).toBeGreaterThan(0);
    expect(view.getByText('Project sync')).toBeTruthy();
    expect(view.getByText('Google Meet')).toBeTruthy();
    expect(view.getByLabelText('Edit meeting details')).toBeTruthy();
    expect(view.getByLabelText('Add meeting to calendar')).toBeTruthy();
  });

  it('confirms and adds the meeting in one tap', async () => {
    const view = await render(<AgentActionCard actionId="action_meeting" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Add meeting to calendar'));
    });

    await waitFor(() =>
      expect(actionService.confirmAndExecuteAction).toHaveBeenCalledWith({}, 'action_meeting', 7)
    );
  });

  it('shows the meeting id and follow-up actions after creation', async () => {
    actionService.getAgentAction.mockResolvedValue({
      ...MEETING_ACTION,
      status: 'completed',
      result: JSON.stringify({
        ok: true,
        event: {
          id: 'cal_123',
          title: 'Meeting',
          when_label: 'Fri, 5 Dec, 5:00 PM',
          location: 'Google Meet',
          notes: 'Project sync',
        },
      }),
    });
    const view = await render(<AgentActionCard actionId="action_meeting" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    expect(view.getByText('Meeting added to your calendar!')).toBeTruthy();
    expect(view.getByText('cal_123')).toBeTruthy();
    expect(view.getByLabelText('Join meeting')).toBeTruthy();
    expect(view.getByLabelText('View in calendar')).toBeTruthy();
    expect(view.getByLabelText('Copy meeting invite')).toBeTruthy();
  });
});

describe('email action presentation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    actionService.getAgentAction.mockResolvedValue(EMAIL_ACTION);
  });

  it('shows the recipient and opens the email preview', async () => {
    const view = await render(<AgentActionCard actionId="action_email" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    expect(view.getByText('person@example.com')).toBeTruthy();
    expect(view.getByLabelText('Preview email')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByLabelText('Preview email'));
    });
    expect(view.getByText('Email preview')).toBeTruthy();
    expect(view.getAllByText(/You are invited to a meeting/).length).toBeGreaterThan(0);
  });

  it('confirms and sends the email in one tap', async () => {
    const view = await render(<AgentActionCard actionId="action_email" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    await act(async () => {
      fireEvent.press(view.getByLabelText('Send email to person@example.com'));
    });

    await waitFor(() =>
      expect(actionService.confirmAndExecuteAction).toHaveBeenCalledWith({}, 'action_email', 7)
    );
  });

  it('shows the sent state with View Email', async () => {
    actionService.getAgentAction.mockResolvedValue({
      ...EMAIL_ACTION,
      status: 'completed',
      result: JSON.stringify({ ok: true, id: 'msg_1' }),
    });
    const view = await render(<AgentActionCard actionId="action_email" />);

    await waitFor(() => expect(actionService.getAgentAction).toHaveBeenCalled());
    expect(view.getByText('Email sent!')).toBeTruthy();
    expect(view.getByLabelText('View sent email')).toBeTruthy();
  });
});
