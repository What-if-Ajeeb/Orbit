import { describe, expect, it, vi } from 'vitest';

import { hostSynthesize } from './hostSynthesis';

const requestCompletion = vi.fn();

vi.mock('@/engine/ai/settings', () => ({
  loadAiSettings: vi.fn(async () => ({ provider: 'ollama' })),
}));

vi.mock('@/engine/ai/providers', () => ({
  requestCompletion: (...args: unknown[]) => requestCompletion(...args),
}));

const sources = [{ id: 'step:0', content: 'Orbit is local.' }];

describe('hostSynthesize', () => {
  it('reuses requestCompletion with no tools and validates citations', async () => {
    requestCompletion.mockResolvedValueOnce({
      text: JSON.stringify({
        text: 'Orbit is local.',
        citations: [{ id: 'step:0' }],
        claims: [{ claim: 'Orbit is local', sources: ['step:0'] }],
        uncertainty: 'None',
      }),
      toolCalls: [],
    });

    const result = await hostSynthesize({ instructions: 'Summarize', sources });

    expect(result.text).toBe('Orbit is local.');
    expect(requestCompletion).toHaveBeenCalledWith(
      expect.anything(),
      expect.arrayContaining([
        expect.objectContaining({ role: 'system' }),
        expect.objectContaining({ role: 'user' }),
      ]),
      [],
      {}
    );
  });

  it('rejects a fabricated citation', async () => {
    requestCompletion.mockResolvedValueOnce({
      text: JSON.stringify({
        text: 'Answer',
        citations: [{ id: 'url:https://fake.example' }],
        claims: [],
        uncertainty: 'None',
      }),
      toolCalls: [],
    });

    await expect(hostSynthesize({ instructions: 'Summarize', sources })).rejects.toThrow(
      /grounding/
    );
  });
});
