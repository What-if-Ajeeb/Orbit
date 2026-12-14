import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

function source(file: string): string {
  return readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
}

const cards = [
  source('ApprovalCardFrame.tsx'),
  source('EmailCard.tsx'),
  source('MeetingCard.tsx'),
  source('AgentActionCard.tsx'),
];

describe('approval cards', () => {
  it('never offers Undo', () => {
    for (const card of cards) {
      expect(card).not.toMatch(/\bUndo\b/i);
    }
  });

  it('does not put Not now on MeetingCard', () => {
    expect(source('MeetingCard.tsx')).not.toContain('Not now');
  });

  it('does not wire the outbound hold into the cards', () => {
    for (const card of cards) {
      expect(card).not.toContain('outbound_hold');
    }
  });
});
