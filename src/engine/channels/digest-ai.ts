import type { SQLiteDatabase } from 'expo-sqlite';

import { loadMonitorSettings } from '@/engine/monitoring/settings';

import { getChannelStore } from '@/engine/channels/store';
import type { ChannelStatus } from '@/engine/channels/types';

/** At most one AI rewrite per channel per hour. */
export const AI_DIGEST_RATE_LIMIT_MS = 60 * 60 * 1000;

export type AiDigestGenerate = (input: {
  channelName: string;
  purpose: string | null;
  systemSummary: string;
}) => Promise<string>;

async function defaultGenerate(input: {
  channelName: string;
  purpose: string | null;
  systemSummary: string;
}): Promise<string> {
  const [{ loadAiSettings, isAiConfigured }, { requestCompletion }] = await Promise.all([
    import('@/engine/ai/settings'),
    import('@/engine/ai/providers'),
  ]);
  const aiSettings = await loadAiSettings();

  if (!isAiConfigured(aiSettings)) {
    return '';
  }

  const turn = await requestCompletion(
    aiSettings,
    [
      {
        role: 'system',
        content:
          'Rewrite this verified Orbit channel status line as one short natural line of at most 300 characters. Use only the facts in the line; do not add items, people, deadlines or statuses, and keep every count exact. Reply with only the rewritten line.',
      },
      {
        role: 'user',
        content: `Channel: ${input.channelName}${input.purpose ? ` — ${input.purpose}` : ''}\nStatus: ${input.systemSummary}`,
      },
    ],
    [],
    { maxTokens: 100 }
  );

  return turn.text?.trim() ?? '';
}

function sanitizeAiSummary(value: string): string {
  const clean = value.replace(/\s+/g, ' ').trim();

  if (!clean || clean.startsWith('[SILENT]')) {
    return '';
  }

  return clean.slice(0, 300);
}

/**
 * Opt-in AI rewrite of one channel's digest line (setting
 * `aiChannelDigests`, off by default). Counts always stay system-verified;
 * only the summary text changes and `source` becomes `'ai'`. Any failure
 * keeps the system row. Callers invoke this after meaningful channel turns.
 */
export async function maybeBuildAiChannelDigest(
  db: SQLiteDatabase,
  userId: number,
  channelId: string,
  options: {
    now?: number;
    generate?: AiDigestGenerate;
    enabled?: boolean;
  } = {}
): Promise<ChannelStatus | null> {
  const now = options.now ?? Date.now();
  const settings = options.enabled === undefined ? await loadMonitorSettings() : null;

  if (options.enabled === undefined && !settings?.aiChannelDigests) {
    return null;
  }

  if (options.enabled === false) {
    return null;
  }

  const store = getChannelStore(db);
  const channel = await store.getChannel(userId, channelId);

  if (!channel || channel.archivedAt !== null) {
    return null;
  }

  const existing = await store.getChannelDigest(userId, channelId);

  if (
    existing?.source === 'ai' &&
    now - existing.updatedAt < AI_DIGEST_RATE_LIMIT_MS
  ) {
    return existing;
  }

  const system = await store.refreshChannelDigest(userId, channelId, now);

  if (!system) {
    return null;
  }

  let summary = '';

  try {
    summary = sanitizeAiSummary(
      await (options.generate ?? defaultGenerate)({
        channelName: channel.name,
        purpose: channel.purpose,
        systemSummary: system.summary,
      })
    );
  } catch (error) {
    console.warn('AI channel digest failed; keeping the system summary.', error);
    return system;
  }

  if (!summary) {
    return system;
  }

  return (await store.recordAiChannelDigest(userId, channelId, summary, now)) ?? system;
}
