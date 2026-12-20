import { describe, expect, it } from 'vitest';

import {
  buildSynthesisPrompt,
  collectSynthesisSources,
  parseSynthesisResponse,
  validateSynthesis,
} from './synthesis';

describe('collectSynthesisSources', () => {
  it('keeps step provenance and URLs, deduped and capped', () => {
    const sources = collectSynthesisSources(
      [
        { result: { text: 'Read https://a.example/x and https://b.example/y' } },
        { result: { text: 'Again https://a.example/x' } },
      ],
      3
    );

    expect(sources.map((source) => source.id)).toEqual([
      'step:0',
      'url:https://a.example/x',
      'url:https://b.example/y',
    ]);
  });
});

describe('synthesis prompt and validation', () => {
  const sources = [{ id: 'step:0', content: 'Orbit was founded in 2024.' }];

  it('includes source ids in the prompt', () => {
    const prompt = buildSynthesisPrompt({ instructions: 'When?', sources });
    expect(prompt.system).toContain('Never invent a citation');
    expect(prompt.user).toContain('[step:0]');
  });

  it('parses a JSON response with surrounding text', () => {
    const result = parseSynthesisResponse(
      'Here:\n```json\n{"text":"2024","citations":[{"id":"step:0"}],"claims":[{"claim":"Founded 2024","sources":["step:0"]}],"uncertainty":"None"}\n```'
    );

    expect(result.text).toBe('2024');
    expect(result.claims[0].sources).toEqual(['step:0']);
  });

  it('rejects fabricated citations and unsupported claims', () => {
    const issues = validateSynthesis(
      {
        text: 'Answer',
        citations: [{ id: 'url:https://fake.example' }],
        claims: [{ claim: 'Made up', sources: [] }],
        uncertainty: 'Some',
      },
      sources.map((source) => source.id)
    );

    expect(issues).toContain('unknown citation url:https://fake.example');
    expect(issues).toContain('claim has no source: Made up');
  });

  it('rejects a response without text or uncertainty', () => {
    expect(() => parseSynthesisResponse('{"text":"","uncertainty":"None"}')).toThrow(/no text/);
    expect(() => parseSynthesisResponse('{"text":"Answer"}')).toThrow(/uncertainty/);
  });
});
