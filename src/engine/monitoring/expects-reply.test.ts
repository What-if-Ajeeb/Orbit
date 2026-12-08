import { describe, expect, it } from 'vitest';

import { expectsReplyFromReply } from '@/engine/monitoring/expects-reply';

describe('expectsReplyFromReply', () => {
  it('marks questions and explicit follow-up requests', () => {
    expect(expectsReplyFromReply('Should I archive it?')).toBe(true);
    expect(expectsReplyFromReply('Tell me which one you prefer.')).toBe(true);
  });

  it('keeps ordinary replies and oversized text out of the monitoring loop', () => {
    expect(expectsReplyFromReply('Done.')).toBe(false);
    expect(expectsReplyFromReply('This is not a question')).toBe(false);
    expect(expectsReplyFromReply('Done?'.repeat(1_000))).toBe(false);
  });
});
