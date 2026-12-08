import { describe, expect, it } from 'vitest';

import type { BuddyAgentEvent } from '@/engine/buddy/events';
import {
  buildBuddyChatContext,
  MAX_BUDDY_CONTEXT_CHARS,
  MAX_BUDDY_CONTEXT_EVENTS,
} from '@/engine/ai/buddy-chat-context';

const base = { eventKey: 'evt_1', userId: 1, occurredAt: 100 };

const events: BuddyAgentEvent[] = [
  { ...base, source: 'runtime', type: 'tool_completed', toolName: 'shell.exec --token=SECRET', outcome: 'success', durationBucket: 'fast' },
  { ...base, source: 'runtime', type: 'approval_required', toolName: 'files.write /tmp/private.txt', reasonCode: 'policy' },
  { ...base, source: 'task', type: 'task_failed', taskId: 'trace-42', failureKind: 'blocked' },
];

describe('buildBuddyChatContext', () => {
  it('renders only bounded event facts, never raw tool names, ids or paths', () => {
    const context = buildBuddyChatContext(events);
    expect(context).toContain('shell check success (fast)');
    expect(context).toContain('Approval needed for a policy reason');
    expect(context).toContain('Task stopped: blocked');

    for (const secret of ['SECRET', '/tmp/private.txt', 'trace-42', 'shell.exec', 'files.write']) {
      expect(context).not.toContain(secret);
    }
  });

  it('omits chat excerpt unless the user opted in', () => {
    const reply = 'Use token sk-abc123def456 to finish the task.';
    expect(buildBuddyChatContext(events, reply)).not.toContain('Last agent reply');
    const optedIn = buildBuddyChatContext(events, reply, { includeChat: true });
    expect(optedIn).toContain('Last agent reply (excerpt)');
    expect(optedIn).not.toContain('sk-abc123def456');
  });

  it('caps event count and total context length', () => {
    const many: BuddyAgentEvent[] = Array.from({ length: 40 }, (_unused, index) => ({
      ...base,
      eventKey: `evt_${index}`,
      source: 'task' as const,
      type: 'task_progress' as const,
      taskId: `task-${index}`,
      progressKind: 'step' as const,
    }));

    const context = buildBuddyChatContext(many, 'x'.repeat(5_000), { includeChat: true });
    expect(context.length).toBeLessThanOrEqual(MAX_BUDDY_CONTEXT_CHARS);
    expect(context.split('\n').length - 1).toBeLessThanOrEqual(MAX_BUDDY_CONTEXT_EVENTS);
  });
});
