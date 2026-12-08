import type { AiSettings } from '@/engine/ai/settings';
import { formatBriefMessage, type DailyBrief } from '@/engine/monitoring/brief';
import type { MonitorSettings } from '@/engine/monitoring/types';

export type BriefSummary = {
  /** Suggestion only; empty when AI is off or unavailable. */
  text: string;
  usedAi: boolean;
};

/**
 * Opt-in only. AI never replaces the deterministic brief: it returns a short
 * note that is stored and rendered separately from the verified item list.
 * A missing key, offline phone or provider failure yields no note at all.
 */
export async function buildBriefSummary(input: {
  brief: DailyBrief;
  settings: MonitorSettings;
}): Promise<BriefSummary> {
  if (!input.settings.aiBrief) return { text: '', usedAi: false };
  if (input.brief.items.length === 0) return { text: '', usedAi: false };

  const verified = formatBriefMessage(input.brief);

  try {
    const [{ loadAiSettings, isAiConfigured }, { requestCompletion }] = await Promise.all([
      import('@/engine/ai/settings'),
      import('@/engine/ai/providers'),
    ]);
    const aiSettings: AiSettings = await loadAiSettings();
    if (!isAiConfigured(aiSettings)) return { text: '', usedAi: false };

    const turn = await requestCompletion(
      aiSettings,
      [
        {
          role: 'system',
          content:
            'Write at most two calm sentences that point to the most important item in this verified Orbit monitoring list. Use only the items listed. Do not add facts, deadlines, people or statuses that are not present. Do not claim any action was taken. This note is a suggestion, not a verified summary. If nothing in the list is worth surfacing, reply exactly [SILENT] and nothing else.',
        },
        { role: 'user', content: verified },
      ],
      [],
      { maxTokens: 120 }
    );

    const text = turn.text?.trim();
    if (!text || text.startsWith('[SILENT]')) {
      return { text: '', usedAi: false };
    }
    return { text, usedAi: true };
  } catch (error) {
    console.warn('AI brief note failed; the verified brief is unchanged.', error);
    return { text: '', usedAi: false };
  }
}
