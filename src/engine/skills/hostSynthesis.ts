import { requestCompletion } from '@/engine/ai/providers';
import { loadAiSettings } from '@/engine/ai/settings';
import {
  buildSynthesisPrompt,
  parseSynthesisResponse,
  validateSynthesis,
  type SynthesisRequest,
  type SynthesisResult,
} from '@/engine/skills/synthesis';

/** Reuses Orbit's configured provider; it adds no second model runtime. */
export async function hostSynthesize(request: SynthesisRequest): Promise<SynthesisResult> {
  const settings = await loadAiSettings();
  const prompt = buildSynthesisPrompt(request);
  const turn = await requestCompletion(
    settings,
    [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    [],
    request.signal ? { signal: request.signal } : {}
  );
  const result = parseSynthesisResponse(turn.text);
  const issues = validateSynthesis(
    result,
    request.sources.map((source) => source.id)
  );

  if (issues.length > 0) {
    throw new Error(`Synthesis failed its grounding check: ${issues.join('; ')}.`);
  }

  return result;
}
