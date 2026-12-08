import { describe, expect, it } from 'vitest';

import { checkTurnResponse } from '@/engine/hybrid-agent/turn-response-check';

const call = { id: 'c1', name: 'list_tasks', arguments: '{}' };

describe('turn response check', () => {
  it('continues when the model emits tool calls', () => {
    expect(
      checkTurnResponse({ text: 'working', toolCalls: [call] }, { wrapUp: false })
    ).toEqual({ action: 'tools', text: 'working', toolCalls: [call] });
  });

  it('finishes on text and distinguishes an empty response', () => {
    expect(checkTurnResponse({ text: 'done', toolCalls: [] }, { wrapUp: false })).toMatchObject({
      action: 'final',
      reason: 'text',
    });
    expect(checkTurnResponse({ text: '  ', toolCalls: [] }, { wrapUp: false })).toMatchObject({
      action: 'final',
      reason: 'empty',
    });
  });

  it('always finishes a wrap-up call even if tools were emitted', () => {
    expect(checkTurnResponse({ text: 'final', toolCalls: [call] }, { wrapUp: true })).toEqual({
      action: 'final',
      reason: 'wrap_up',
      text: 'final',
    });
  });
});
