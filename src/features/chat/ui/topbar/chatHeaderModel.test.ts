import { describe, expect, it } from 'vitest';

import {
  chatHeaderModel,
  conversationDot,
  type ChatHeaderContext,
  type ChatHeaderStatus,
} from './chatHeaderModel';

const CONTEXTS: ChatHeaderContext[] = ['main', 'channel', 'history', 'task'];
const STATUSES: ChatHeaderStatus[] = ['idle', 'working', 'needs', 'error'];

const full = {
  title: 'Launch plan',
  channelName: 'travel',
  bindingName: 'Slack',
  historyDate: 'Dec 14',
  agentName: 'Master Agent',
  modelName: 'Ollama',
  friendlyStep: 'Searching your email',
  taskStatus: 'Needs review',
};

describe('conversationDot', () => {
  it.each([
    [{}, null],
    [{ running: true }, 'running'],
    [{ needsInput: true }, 'attention'],
    [{ unread: true }, 'attention'],
    [{ running: true, unread: true }, 'attention'],
    [{ running: true, needsInput: true }, 'attention'],
    [{ needsInput: false, unread: false, running: false }, null],
  ] as const)('%j -> %s', (input, expected) => {
    expect(conversationDot(input)).toBe(expected);
  });
});

describe('chatHeaderModel', () => {
  it.each(
    CONTEXTS.flatMap((context) =>
      STATUSES.flatMap((status) => [
        [context, status, full],
        [context, status, {}],
      ] as const)
    )
  )('%s + %s + %j', (context, status, data) => {
    const model = chatHeaderModel({ context, status, ...data });

    expect(model.title).not.toContain('undefined');
    expect(model.subtitle).not.toContain('undefined');
    expect(model.subtitle).not.toContain('null');
    expect(model.statusDot).toBe(status === 'idle' ? null : status);
    expect(model.dot).toBeNull();
  });

  it.each([
    [true, false, false, 'attention'],
    [false, true, false, 'attention'],
    [false, false, true, 'running'],
    [true, false, true, 'attention'],
    [false, false, false, null],
  ] as const)(
    'needs=%s unread=%s running=%s -> %s',
    (needsInputElsewhere, unreadElsewhere, runningElsewhere, expected) => {
      expect(
        chatHeaderModel({
          context: 'main',
          needsInputElsewhere,
          unreadElsewhere,
          runningElsewhere,
        }).dot
      ).toBe(expected);
    }
  );

  it('keeps creator mode visible beside context and status', () => {
    expect(chatHeaderModel({ context: 'main', creatorMode: true }).subtitle).toBe(
      'Main thread · Creator mode'
    );
    expect(
      chatHeaderModel({ context: 'main', status: 'working', creatorMode: true }).subtitle
    ).toBe('Working on it… · Creator mode');
  });

  it('prefers the channel binding over the agent name', () => {
    expect(
      chatHeaderModel({
        context: 'channel',
        channelName: 'travel',
        bindingName: 'Slack',
        agentName: 'Master Agent',
      }).subtitle
    ).toBe('Channel · Slack');
  });

  it('shows history date and task status', () => {
    expect(
      chatHeaderModel({ context: 'history', title: 'Hi', historyDate: 'Dec 14' }).subtitle
    ).toBe('Chat history · Dec 14');
    expect(
      chatHeaderModel({ context: 'task', title: 'T', taskStatus: 'Needs review' }).subtitle
    ).toBe('Needs review');
  });

  it('never invents a title when data is missing', () => {
    expect(chatHeaderModel({ context: 'main' }).title).toBe('');
    expect(chatHeaderModel({ context: 'channel' }).title).toBe('');
    expect(chatHeaderModel({ context: 'history' }).title).toBe('');
    expect(chatHeaderModel({ context: 'task' }).title).toBe('');
  });
});
