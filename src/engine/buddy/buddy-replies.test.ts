import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buddyWatcherInstruction, detectBuddyAddress } from '@/engine/buddy/address';
import {
  getBuddyDiagnostics,
  recordBuddyDecision,
  resetBuddyDiagnostics,
} from '@/engine/buddy/diagnostics';
import { BuddyReactionThrottle, BUDDY_GLOBAL_COOLDOWN_MS } from '@/engine/buddy/engine/reaction-policy';
import { publishBuddyEvent, resetBuddyEventBus, subscribeBuddyEvents, type BuddyAgentEvent } from '@/engine/buddy/events';
import {
  publishAddressedByName,
  publishApprovalResolved,
  publishAssistantFinished,
  publishBuddyError,
  publishChatMessageSent,
} from '@/engine/buddy/event-sources';
import { isReactionAllowed } from '@/engine/buddy/reaction-settings';
import {
  buildAddressedBuddyInput,
  clampBuddyBubble,
  redactBuddyChatExcerpt,
  stockBuddyReply,
} from '@/engine/buddy/reaction-reply';
import type { UserBuddy } from '@/engine/buddy/types';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
}));

const buddy: UserBuddy = {
  id: 'buddy-1',
  userId: 1,
  speciesId: 'fox',
  nickname: 'Kiko',
  currentFormId: 'fox_base',
  level: 2,
  xp: 0,
  bond: 10,
  isActive: true,
  mood: 'happy',
  unlockedForms: ['fox_base'],
  createdAt: 1,
  updatedAt: 1,
  lastInteractedAt: null,
};

function event(type: BuddyAgentEvent['type'], source: BuddyAgentEvent['source'] = 'task'): BuddyAgentEvent {
  return {
    eventKey: `evt-${type}`,
    userId: 1,
    occurredAt: 1000,
    source,
    type,
  } as BuddyAgentEvent;
}

describe('Buddy addressed-by-name detection', () => {
  it('detects vocative starts with generic buddy, punctuation and Hinglish', () => {
    expect(detectBuddyAddress('Kiko, what do you think?', ['Kiko'])).toMatchObject({
      matched: true,
      vocative: true,
    });
    expect(detectBuddyAddress('buddy: kaise ho?', ['Kiko'])).toMatchObject({
      matched: true,
      vocative: true,
    });
    expect(detectBuddyAddress('Arre buddy, kya scene hai?', ['Kiko'])).toMatchObject({
      matched: true,
      vocative: false,
    });
    expect(detectBuddyAddress('akiko said hello', ['Kiko']).matched).toBe(false);
  });
});

describe('Buddy reaction policy and diagnostics', () => {
  beforeEach(() => resetBuddyDiagnostics());

  it('enforces a global cooldown, rate cap, typing/voice suppression and resets', () => {
    const throttle = new BuddyReactionThrottle();
    const first = event('task_completed');
    expect(throttle.allow(first, 10_000, { typing: false, voiceActive: false })).toBe('fired');
    expect(throttle.allow(event('tool_completed'), 10_000 + BUDDY_GLOBAL_COOLDOWN_MS - 1, {
      typing: false,
      voiceActive: false,
    })).toBe('cooldown');
    expect(throttle.allow(event('tool_completed'), 30_000, {
      typing: true,
      voiceActive: false,
    })).toBe('typing');
    expect(throttle.allow(event('tool_completed'), 30_001, {
      typing: false,
      voiceActive: true,
    })).toBe('typing');

    throttle.reset();
    let now = 100_000;
    for (let index = 0; index < 6; index += 1) {
      expect(throttle.allow(event('task_completed'), now, { typing: false, voiceActive: false })).toBe('fired');
      now += BUDDY_GLOBAL_COOLDOWN_MS + 1;
    }
    expect(throttle.allow(event('task_completed'), now, { typing: false, voiceActive: false })).toBe('cooldown');
  });

  it('keeps only the last 20 sanitized decisions', () => {
    for (let index = 0; index < 25; index += 1) {
      recordBuddyDecision({ reason: index % 2 === 0 ? 'fired' : 'cooldown', eventType: 'assistant_finished' });
    }
    const entries = getBuddyDiagnostics();
    expect(entries).toHaveLength(20);
    expect(entries[entries.length - 1]?.reason).toBe('fired');
    expect(JSON.stringify(entries)).not.toContain('password');
  });

  it('implements Off/Minimal/Full semantics', () => {
    expect(isReactionAllowed('off', event('task_completed'))).toBe(false);
    expect(isReactionAllowed('off', event('user_interaction', 'buddy'))).toBe(false);
    expect(isReactionAllowed('minimal', event('approval_required', 'runtime'))).toBe(true);
    expect(isReactionAllowed('minimal', event('error', 'runtime'))).toBe(true);
    expect(isReactionAllowed('minimal', event('addressed_by_name', 'chat'))).toBe(true);
    expect(isReactionAllowed('minimal', event('tool_completed', 'runtime'))).toBe(false);
    expect(isReactionAllowed('full', event('tool_completed', 'runtime'))).toBe(true);
  });
});

describe('Buddy new event triggers', () => {
  beforeEach(() => resetBuddyEventBus());

  it('publishes sanitized chat, assistant, approval and error events', () => {
    const seen: BuddyAgentEvent[] = [];
    subscribeBuddyEvents((item) => seen.push(item));

    publishChatMessageSent({ userId: 1, occurrenceId: 'msg-1' });
    publishAssistantFinished({ userId: 1, turnKey: 'turn-1', outcome: 'done' });
    publishApprovalResolved({
      userId: 1,
      taskId: 'task-1',
      toolName: 'shell.exec --token=SECRET',
      approvalId: 'approval-secret',
      granted: true,
    });
    publishApprovalResolved({
      userId: 1,
      taskId: 'task-1',
      toolName: 'files.write',
      approvalId: 'approval-secret-2',
      granted: false,
    });
    publishBuddyError({ userId: 1, occurrenceId: 'err-1', errorKind: 'provider' });
    publishAddressedByName({ userId: 1, occurrenceId: 'addr-1' });

    expect(seen.map((item) => item.type)).toEqual([
      'user_interaction',
      'assistant_finished',
      'approval_granted',
      'approval_denied',
      'error',
      'addressed_by_name',
    ]);
    const serialized = JSON.stringify(seen);
    expect(serialized).not.toContain('SECRET');
    expect(serialized).not.toContain('approval-secret');
    expect(serialized).not.toContain('shell.exec');
    expect(serialized).not.toContain('msg-1');
  });

  it('accepts new event types through the bus', () => {
    expect(publishBuddyEvent({
      eventKey: 'evt-address',
      userId: 1,
      occurredAt: 1,
      source: 'chat',
      type: 'addressed_by_name',
      surface: 'agent_chat',
    })).toBe(true);
  });
});

describe('Buddy bubble text and redaction', () => {
  it('keeps stock lines deterministic, in character, and under 140 chars', () => {
    const first = stockBuddyReply(buddy);
    expect(stockBuddyReply(buddy)).toBe(first);
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(140);
    expect(first).toMatch(/Kiko|explor/i);
    expect(clampBuddyBubble('x'.repeat(300)).length).toBeLessThanOrEqual(140);
  });

  it('redacts secrets and PII through sensitive_check rules', () => {
    const raw =
      'Kiko my password is hunter2 and API key sk-abcdefghijklmnopqrstuvwx email me at a@b.com';
    const redacted = redactBuddyChatExcerpt(raw);
    for (const secret of ['hunter2', 'sk-abcdefghijklmnopqrstuvwx', 'a@b.com']) {
      expect(redacted).not.toContain(secret);
    }
    expect(redacted.length).toBeLessThanOrEqual(240);
  });

  it('sends only the redacted excerpt when chat context is on, and event summaries otherwise', () => {
    const raw = 'Kiko my password is hunter2 email me at a@b.com';
    const withContext = buildAddressedBuddyInput({
      buddy,
      message: raw,
      includeChatContext: true,
      contextEvents: [event('tool_completed', 'runtime')],
      lastAssistantReply: 'saved reply',
    });
    expect(withContext.includeChatContext).toBe(true);
    expect(withContext.message).not.toContain('hunter2');
    expect(withContext.message).not.toContain('a@b.com');
    expect(withContext.message).toContain('[redacted]');
    expect(withContext.lastAssistantReply).toBe('saved reply');

    const withoutContext = buildAddressedBuddyInput({
      buddy,
      message: raw,
      includeChatContext: false,
      contextEvents: [event('tool_completed', 'runtime')],
      lastAssistantReply: 'saved reply',
    });
    expect(withoutContext.includeChatContext).toBe(false);
    expect(withoutContext.message).not.toContain('hunter2');
    expect(withoutContext.message).not.toContain('a@b.com');
    expect(withoutContext.lastAssistantReply).toBeNull();
    expect(withoutContext.contextEvents?.length).toBe(1);
  });

  it('builds a one-line watcher instruction that never impersonates Buddy', () => {
    const note = buddyWatcherInstruction('Kiko');
    expect(note.split('\n')).toHaveLength(1);
    expect(note).toContain('separate');
    expect(note).toContain('do not impersonate');
  });
});
