import { describe, expect, it } from 'vitest';

import { conversationalVerification, verificationToState } from '@/engine/hybrid-agent/verification';

describe('hybrid conversational verification', () => {
  it('never claims a conversational reply was verified work', () => {
    const verification = conversationalVerification();

    expect(verification.verified).toBe(false);
    expect(verification.status).toBe('conversational');
    expect(verification.evidence).toEqual({ conversational: true });
  });

  it('still completes the turn without a task badge', () => {
    expect(verificationToState(conversationalVerification())).toBe('COMPLETED');
  });
});
