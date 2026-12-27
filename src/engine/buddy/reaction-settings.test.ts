import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BuddyAgentEvent } from '@/engine/buddy/events';
import {
  isReactionAllowed,
  loadBuddyReactionMode,
  saveBuddyReactionMode,
} from '@/engine/buddy/reaction-settings';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
}));

type MemoryStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function memoryStorage(): MemoryStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function webStorage(): MemoryStorage {
  return (globalThis as { localStorage: MemoryStorage }).localStorage;
}

describe('Buddy reaction settings', () => {
  beforeEach(() => {
    (globalThis as { localStorage?: MemoryStorage }).localStorage = memoryStorage();
  });

  it('defaults to full when nothing is stored', async () => {
    expect(await loadBuddyReactionMode()).toBe('full');
  });

  it('round-trips all three modes', async () => {
    for (const mode of ['off', 'minimal', 'full'] as const) {
      expect(await saveBuddyReactionMode(mode)).toBe(mode);
      expect(await loadBuddyReactionMode()).toBe(mode);
    }
  });

  it('falls back to full for unknown stored values and corrupt JSON', async () => {
    webStorage().setItem('orbit.buddy.reactions.v1', JSON.stringify('loud'));
    expect(await loadBuddyReactionMode()).toBe('full');

    webStorage().setItem('orbit.buddy.reactions.v1', '{not-json');
    expect(await loadBuddyReactionMode()).toBe('full');
  });

  it('migrates legacy booleans without turning full users off', async () => {
    webStorage().setItem('orbit.buddy.reactions.v1', JSON.stringify(true));
    expect(await loadBuddyReactionMode()).toBe('full');

    webStorage().setItem('orbit.buddy.reactions.v1', JSON.stringify(false));
    expect(await loadBuddyReactionMode()).toBe('minimal');
  });
});

describe('reaction preference filtering', () => {
  const taskEvent = (type: BuddyAgentEvent['type']) =>
    ({ type, source: 'task', userId: 1, occurredAt: 1, eventKey: `key-${type}` }) as BuddyAgentEvent;
  const buddyEvent = () =>
    ({
      type: 'user_interaction',
      source: 'buddy',
      userId: 1,
      occurredAt: 1,
      eventKey: 'buddy-play',
      interaction: 'play',
    }) as BuddyAgentEvent;

  it('off hides every event including Buddy chat and pet care', () => {
    expect(isReactionAllowed('off', taskEvent('task_completed'))).toBe(false);
    expect(isReactionAllowed('off', taskEvent('tool_started'))).toBe(false);
    expect(isReactionAllowed('off', buddyEvent())).toBe(false);
    expect(isReactionAllowed('off', taskEvent('addressed_by_name'))).toBe(false);
  });

  it('minimal keeps only approvals and failures', () => {
    expect(isReactionAllowed('minimal', taskEvent('approval_required'))).toBe(true);
    expect(isReactionAllowed('minimal', taskEvent('task_failed'))).toBe(true);
    expect(isReactionAllowed('minimal', taskEvent('task_completed'))).toBe(false);
    expect(isReactionAllowed('minimal', taskEvent('agent_idle'))).toBe(false);
  });

  it('full allows every agent event', () => {
    expect(isReactionAllowed('full', taskEvent('task_completed'))).toBe(true);
    expect(isReactionAllowed('full', taskEvent('agent_idle'))).toBe(true);
  });
});
