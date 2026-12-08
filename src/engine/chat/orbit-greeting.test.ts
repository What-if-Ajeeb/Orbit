import { describe, expect, it } from 'vitest';

import { hasOrbitGreeting, ORBIT_GREETING_MARKER } from './orbit-greeting';

describe('Orbit greeting detection', () => {
  it('detects a prior Orbit greeting in assistant history', () => {
    expect(
      hasOrbitGreeting([
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: `${ORBIT_GREETING_MARKER}.` },
      ])
    ).toBe(true);
  });

  it('ignores user text and non-Orbit assistant replies', () => {
    expect(
      hasOrbitGreeting([
        { role: 'user', content: ORBIT_GREETING_MARKER },
        { role: 'assistant', content: 'Done — task added.' },
      ])
    ).toBe(false);
  });

  it('returns false for an empty history', () => {
    expect(hasOrbitGreeting([])).toBe(false);
  });
});
