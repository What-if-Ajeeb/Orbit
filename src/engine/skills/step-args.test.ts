import { describe, expect, it } from 'vitest';

import { stepArguments } from './step-args';

describe('stepArguments', () => {
  it('maps from the capability input', () => {
    expect(
      stepArguments({ tool: 'x', map: { query: 'topic' } }, { topic: 'orbit' })
    ).toEqual({ query: 'orbit' });
  });

  it('maps from a previous step result', () => {
    expect(
      stepArguments({ tool: 'x', map: { content: 'steps.0.result.text' } }, {}, [
        { result: { text: 'summary' } },
      ])
    ).toEqual({ content: 'summary' });
  });

  it('keeps the input value on conflict and leaves missing paths unset', () => {
    expect(
      stepArguments({ tool: 'x', map: { value: 'name', missing: 'nope' } }, { name: 'input' }, [
        { result: { name: 'step' } },
      ])
    ).toEqual({ value: 'input' });
  });
});
