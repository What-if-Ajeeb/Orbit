import { describe, expect, it } from 'vitest';

import type { ChannelChatHeader, TaskDetailHeaderInfo } from '../AgentChatView.types';
import { chatHeaderFor, chatHeaderStatus } from './chatHeaderFor';

const CHANNEL: ChannelChatHeader = {
  id: 'general',
  name: 'general',
  conversationId: 42,
  pluginName: null,
};

const DETAIL: TaskDetailHeaderInfo = {
  title: 'Draft Q3 report',
  status: 'Ready for review',
  conversationId: 7,
};

const BASE = {
  activeTitle: 'Launch plan',
  agentName: 'Research Agent',
  aiLabel: 'Ollama · local',
  channel: null,
  detail: null,
};

describe('chatHeaderFor', () => {
  it('renders the main thread with the agent name', () => {
    const model = chatHeaderFor(BASE);

    expect(model.title).toBe('Launch plan');
    expect(model.subtitle).toBe('Main thread · Research Agent');
    expect(model.leftAction).toBe('menu');
    expect(model.icon).toBe('chat');
  });

  it('renders a channel with its binding, then without one', () => {
    expect(
      chatHeaderFor({ ...BASE, channel: CHANNEL, bindingName: 'CI Bot' })
    ).toMatchObject({ title: 'general', subtitle: 'Channel · CI Bot', icon: 'channel' });
    expect(chatHeaderFor({ ...BASE, channel: CHANNEL }).subtitle).toBe('Channel');
  });

  it('falls back to the channel header plugin name', () => {
    expect(
      chatHeaderFor({
        ...BASE,
        channel: { ...CHANNEL, pluginName: 'Mail' },
      }).subtitle
    ).toBe('Channel · Mail');
  });

  it('renders task detail with its status and back action', () => {
    const model = chatHeaderFor({ ...BASE, detail: DETAIL });

    expect(model).toMatchObject({
      title: 'Draft Q3 report',
      subtitle: 'Ready for review',
      leftAction: 'back',
      icon: 'task',
    });
  });

  it('shows the friendly step while working', () => {
    expect(
      chatHeaderFor({ ...BASE, status: 'working', friendlyStep: 'Searching your email' })
        .subtitle
    ).toBe('Searching your email');
  });

  it('carries attention and running dots', () => {
    expect(chatHeaderFor({ ...BASE, needsInputElsewhere: true }).dot).toBe('attention');
    expect(chatHeaderFor({ ...BASE, unreadElsewhere: true }).dot).toBe('attention');
    expect(chatHeaderFor({ ...BASE, runningElsewhere: true }).dot).toBe('running');
  });
});

describe('chatHeaderStatus', () => {
  it.each([
    [{ running: false, needsInput: false, failed: false }, 'idle'],
    [{ running: true, needsInput: false, failed: false }, 'working'],
    [{ running: false, needsInput: false, failed: true }, 'error'],
    [{ running: true, needsInput: false, failed: true }, 'working'],
    [{ running: true, needsInput: true, failed: true }, 'needs'],
    [{ running: false, needsInput: true, failed: false }, 'needs'],
  ] as const)('%j -> %s', (input, expected) => {
    expect(chatHeaderStatus(input)).toBe(expected);
  });
});
