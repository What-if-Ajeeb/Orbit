import { describe, expect, it, vi } from 'vitest';

import { buildBriefSummary } from '@/engine/monitoring/ai-brief';
import { buildBrief } from '@/engine/monitoring/brief';
import { DEFAULT_MONITOR_SETTINGS } from '@/engine/monitoring/types';

const mocks = vi.hoisted(() => ({
  loadAiSettings: vi.fn(async () => ({})),
  isAiConfigured: vi.fn(() => true),
  requestCompletion: vi.fn(async () => ({ text: 'AI note' })),
}));

vi.mock('@/engine/ai/settings', () => ({
  loadAiSettings: mocks.loadAiSettings,
  isAiConfigured: mocks.isAiConfigured,
}));
vi.mock('@/engine/ai/providers', () => ({ requestCompletion: mocks.requestCompletion }));

const now = new Date(2026, 0, 2, 8, 0, 0).getTime();
const brief = buildBrief({
  findings: [
    {
      fingerprint: 'tasks:1:due',
      source: 'tasks',
      kind: 'due',
      itemId: '1',
      title: 'Pay rent',
      occurredAt: now + 60 * 60 * 1000,
    },
  ],
  settings: DEFAULT_MONITOR_SETTINGS,
  now,
});

describe('opt-in AI brief', () => {
  it('never calls AI by default', async () => {
    const result = await buildBriefSummary({ brief, settings: DEFAULT_MONITOR_SETTINGS });

    expect(result).toEqual({ usedAi: false, text: '' });
    expect(mocks.requestCompletion).not.toHaveBeenCalled();
  });

  it('uses AI only when opted in and falls back to no note on failure', async () => {
    mocks.requestCompletion.mockResolvedValueOnce({ text: 'Just one thing today.' });
    const optedIn = { ...DEFAULT_MONITOR_SETTINGS, aiBrief: true };
    const first = await buildBriefSummary({ brief, settings: optedIn });
    expect(first).toEqual({ text: 'Just one thing today.', usedAi: true });

    mocks.requestCompletion.mockRejectedValueOnce(new Error('offline'));
    const fallback = await buildBriefSummary({ brief, settings: optedIn });
    expect(fallback.usedAi).toBe(false);
    expect(fallback.text).toBe('');
  });

  it('treats the [SILENT] marker as no AI note while keeping the verified brief', async () => {
    mocks.requestCompletion.mockResolvedValueOnce({ text: '[SILENT]' });
    const optedIn = { ...DEFAULT_MONITOR_SETTINGS, aiBrief: true };

    const result = await buildBriefSummary({ brief, settings: optedIn });

    expect(result).toEqual({ text: '', usedAi: false });
    expect(mocks.requestCompletion).toHaveBeenCalledWith(
      expect.anything(),
      expect.arrayContaining([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining('reply exactly [SILENT]'),
        }),
      ]),
      [],
      { maxTokens: 120 }
    );
  });
});
