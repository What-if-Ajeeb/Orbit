import type { AiSettings } from '../ai/settings';
import { formatBriefMessage, type DailyBrief } from './brief';
import type { MonitorSettings } from './types';

export type BriefSummary = {
  text: string;
  usedAi: boolean;
};

/**
 * Opt-in only. The deterministic brief is always the fallback, so a missing
 * key, offline phone or provider failure never blocks the morning brief.
 */
export async function buildBriefSummary(input: {
  brief: DailyBrief;
  settings: MonitorSettings;
}): Promise<BriefSummary> {
  const deterministic = formatBriefMessage(input.brief);
  if (!input.settings.aiBrief) return { text: deterministic, usedAi: false };

  try {
    const [{ loadAiSettings, isAiConfigured }, { requestCompletion }] = await Promise.all([
      import('../ai/settings'),
      import('../ai/providers'),
    ]);
    const aiSettings: AiSettings = await loadAiSettings();
    if (!isAiConfigured(aiSettings)) return { text: deterministic, usedAi: false };

    const turn = await requestCompletion(
      aiSettings,
      [
        {
          role: 'system',
          content:
            'Rewrite this local Orbit monitoring list as a short, calm morning note. Keep every item, add no facts, and never claim an action was taken.',
        },
        { role: 'user', content: deterministic },
      ],
      [],
      { maxTokens: 160 }
    );

    const text = turn.text?.trim();
    return text ? { text, usedAi: true } : { text: deterministic, usedAi: false };
  } catch (error) {
    console.warn('AI brief failed; using the deterministic brief.', error);
    return { text: deterministic, usedAi: false };
  }
}
