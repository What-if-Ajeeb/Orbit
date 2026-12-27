import { describe, expect, it } from 'vitest';

import { ALL_SPECIES_IDS } from '@/engine/buddy/species';
import type { UserBuddy } from '@/engine/buddy/types';
import { getBuddyCharacterProfile } from '@/engine/buddy/characters/profiles';
import type { BuddyAgentEvent, BuddyEventType } from '@/engine/buddy/events';
import {
  buildReactionText,
  REACTION_COMMENT_TEMPLATES,
  REACTION_EVENT_TYPES,
  REACTION_FACT_SLOTS,
  reactionToolCategory,
} from '@/engine/buddy/engine/reaction-text';

function buddyFor(speciesId: string): UserBuddy {
  return {
    id: 'buddy-1',
    userId: 1,
    speciesId,
    nickname: speciesId === 'fox' ? 'Kiko' : null,
    currentFormId: `${speciesId}_base`,
    level: 1,
    xp: 0,
    bond: 0,
    isActive: true,
    mood: 'calm',
    unlockedForms: [`${speciesId}_base`],
    createdAt: 1,
    updatedAt: 1,
    lastInteractedAt: null,
  };
}

function eventFor(type: BuddyEventType, seed = 'evt_test'): BuddyAgentEvent {
  const base = { eventKey: `${seed}:${type}`, userId: 1, occurredAt: 100 };
  switch (type) {
    case 'task_created':
      return { ...base, source: 'task', type, taskId: 'task-1', kind: 'agent', priorityBucket: 'normal' };
    case 'task_started':
      return { ...base, source: 'task', type, taskId: 'task-1', phase: 'ai' };
    case 'task_progress':
      return { ...base, source: 'task', type, taskId: 'task-1', progressKind: 'step' };
    case 'tool_started':
      return { ...base, source: 'runtime', type, toolName: 'files.read' };
    case 'tool_completed':
      return {
        ...base,
        source: 'runtime',
        type,
        toolName: 'files.read',
        outcome: 'success',
        durationBucket: 'fast',
      };
    case 'approval_required':
      return { ...base, source: 'runtime', type, toolName: 'shell.exec', reasonCode: 'risk' };
    case 'task_waiting':
      return { ...base, source: 'task', type, taskId: 'task-1', waitReason: 'approval' };
    case 'task_completed':
      return {
        ...base,
        source: 'task',
        type,
        taskId: 'task-1',
        verified: true,
        priorityBucket: 'normal',
      };
    case 'task_failed':
      return { ...base, source: 'task', type, taskId: 'task-1', failureKind: 'failed' };
    case 'agent_idle':
      return { ...base, source: 'runtime', type, idleReason: 'turn_end' };
    case 'user_interaction':
      return { ...base, source: 'buddy', type, interaction: 'pet', surface: 'buddy_home' };
    case 'assistant_finished':
      return { ...base, source: 'chat', type, outcome: 'done', hadTools: false };
    case 'approval_granted':
      return { ...base, source: 'runtime', type, toolName: 'files.write' };
    case 'approval_denied':
      return { ...base, source: 'runtime', type, toolName: 'files.write' };
    case 'error':
      return { ...base, source: 'runtime', type, errorKind: 'provider' };
    case 'addressed_by_name':
      return { ...base, source: 'chat', type, surface: 'agent_chat' };
  }
}

describe('local Buddy reaction text', () => {
  it('covers all sixteen species and every event type with a short comment', () => {
    for (const speciesId of ALL_SPECIES_IDS) {
      const profile = getBuddyCharacterProfile(speciesId);
      const buddy = buddyFor(speciesId);

      for (const type of REACTION_EVENT_TYPES) {
        const text = buildReactionText(eventFor(type), profile, buddy);
        expect(text.action.length, `${speciesId}/${type} action`).toBeGreaterThan(0);
        expect(text.comment.length, `${speciesId}/${type} comment`).toBeGreaterThan(0);
        expect(text.comment.length, `${speciesId}/${type} comment length`).toBeLessThanOrEqual(140);
        expect(text.templateId.startsWith(`${type}:`)).toBe(true);
      }
    }
  });

  it('builds comments only from allowlisted slots', () => {
    for (const templates of Object.values(REACTION_COMMENT_TEMPLATES)) {
      for (const template of templates) {
        const pattern = /\{\{([a-zA-Z]+)\}\}/g;
        let match = pattern.exec(template);
        while (match) {
          expect(REACTION_FACT_SLOTS).toContain(match[1]);
          match = pattern.exec(template);
        }
      }
    }
  });

  it('never leaks task ids, tool arguments, paths or URLs into the copy', () => {
    const event: BuddyAgentEvent = {
      eventKey: 'TOP_SECRET:/tmp/leak:https://example.com',
      userId: 1,
      occurredAt: 100,
      source: 'runtime',
      type: 'tool_completed',
      taskId: 'trace-42',
      toolName: 'shell.exec --token=TOP_SECRET /tmp/leak',
      outcome: 'success',
      durationBucket: 'fast',
    };
    const text = buildReactionText(event, getBuddyCharacterProfile('fox'), buddyFor('fox'));
    const combined = `${text.action} ${text.comment}`;

    for (const secret of ['TOP_SECRET', '/tmp/leak', 'https://', 'trace-42', 'shell.exec', '--token']) {
      expect(combined).not.toContain(secret);
    }
    expect(text.comment).toContain('shell check');
  });

  it('classifies tool names into coarse categories without exposing the name', () => {
    expect(reactionToolCategory('files.read')).toBe('file');
    expect(reactionToolCategory('web.fetch')).toBe('network');
    expect(reactionToolCategory('shell.exec')).toBe('shell');
    expect(reactionToolCategory('plugin__demo__ping')).toBe('plugin');
    expect(reactionToolCategory('mystery.thing')).toBe('tool');
  });

  it('stays deterministic but never repeats the immediately previous line', () => {
    const event = eventFor('task_completed');
    const profile = getBuddyCharacterProfile('fox');
    const buddy = buddyFor('fox');

    const first = buildReactionText(event, profile, buddy);
    expect(buildReactionText(event, profile, buddy)).toEqual(first);

    let previous = first.templateId;
    for (let index = 0; index < 6; index += 1) {
      const next = buildReactionText(event, profile, buddy, previous);
      expect(next.templateId).not.toBe(previous);
      previous = next.templateId;
    }
  });

  it('marks approvals and failures for attention without granting anything', () => {
    const profile = getBuddyCharacterProfile('fox');
    const buddy = buddyFor('fox');

    expect(buildReactionText(eventFor('approval_required'), profile, buddy).tone).toBe('attention');
    expect(buildReactionText(eventFor('task_failed'), profile, buddy).tone).toBe('attention');
    expect(buildReactionText(eventFor('task_completed'), profile, buddy).tone).toBe('default');
  });
});
