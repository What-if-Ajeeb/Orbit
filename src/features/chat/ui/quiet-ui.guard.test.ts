import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

function source(file: string): string {
  return readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
}

const agentChat = source('AgentChatView.tsx');
const chatBubble = source('ChatBubble.tsx');
const chatListFooter = source('thread/ChatListFooter.tsx');
const chatListRow = source('thread/ChatListRow.tsx');
const chatSuggestions = source('hooks/useChatSuggestions.ts');
const thinking = source('ThinkingIndicator.tsx');

describe('quiet chat UI', () => {
  it('does not render the internal activity timeline in chat', () => {
    expect(agentChat).not.toContain('AgentActivityTimeline');
  });

  it('does not render live tool names while working', () => {
    expect(agentChat).not.toMatch(/<ToolStatusList/);
    expect(chatListFooter).toContain('friendlyStepLabel(');
    expect(thinking).not.toContain('toolName');
  });

  it('never badges the history icon with a count of internal activity', () => {
    expect(agentChat).not.toMatch(/conversations\.length > 9/);
  });

  it('keeps TurnWorkSummary collapsed by default', () => {
    expect(chatBubble).toContain('<TurnWorkSummary events={toolEvents} />');
    expect(chatBubble).not.toMatch(/<TurnWorkSummary[^>]*expanded/);
  });

  it('shows follow-ups only under the latest reply', () => {
    expect(chatSuggestions).toContain('index === lastAssistantIndex');
    expect(chatSuggestions).toContain('welcome && followUpsAllowed');
    expect(chatSuggestions).toContain('index === lastAssistantIndex && followUpsAllowed');
  });

  it('shows Copy and Retry only on the last reply', () => {
    expect(chatSuggestions).toContain('index === lastUserIndex || index === lastAssistantIndex');
    expect(chatListRow).toContain('<MessageActions');
  });
});
