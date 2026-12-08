import { describe, expect, it } from 'vitest';

import { buildTurnResult, completed } from '@/engine/hybrid-agent/turn-finalizer';

describe('turn finalizer', () => {
  it('builds a result and preserves cleanup_errors + fileExports', () => {
    const r = buildTurnResult({
      reply: 'ok',
      traces: [],
      artifacts: [],
      toolEvents: [],
      mode: 'local',
      taskId: 't1',
      status: 'completed',
      hybridState: 'COMPLETED',
      verification: { verified: true, status: 'verified', reason: 'ok', evidence: {} },
      fileExports: [{ uri: 'file://x', fileName: 'x.ics', mimeType: 'text/calendar' }],
      cleanupErrors: ['cleanup failed'],
      toolCalls: [],
    });
    expect(r.fileExports).toHaveLength(1);
    expect(r.cleanupErrors).toEqual(['cleanup failed']);
  });

  it('completed requires verified + COMPLETED', () => {
    expect(completed('COMPLETED', { verified: true, status: 'verified', reason: '', evidence: {} })).toBe(true);
    expect(completed('COMPLETED', { verified: false, status: 'unverified', reason: '', evidence: {} })).toBe(false);
  });
});
