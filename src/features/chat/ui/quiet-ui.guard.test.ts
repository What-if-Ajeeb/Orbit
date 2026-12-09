import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./AgentChatView.tsx', import.meta.url), 'utf8');

describe('quiet chat UI', () => {
  it('does not render the internal activity timeline in chat', () => {
    expect(source).not.toContain('AgentActivityTimeline');
  });

  it('does not render live tool names while working', () => {
    expect(source).not.toMatch(/<ToolStatusList/);
  });

  it('never badges the history icon with a count of internal activity', () => {
    expect(source).not.toMatch(/conversations\.length > 9/);
  });
});
