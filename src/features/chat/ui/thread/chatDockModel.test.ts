import { describe, expect, it } from 'vitest';

import {
  chatDockKind,
  latestSuggestions,
  shouldShowApprovalBanner,
} from './chatDockModel';

describe('chatDockKind', () => {
  const base = {
    hidden: false,
    needsInputCount: 0,
    suggestionCount: 0,
    voiceHintVisible: false,
  };

  it('hides everything while the keyboard is open or typing', () => {
    expect(
      chatDockKind({ ...base, hidden: true, needsInputCount: 2, suggestionCount: 1 })
    ).toBe('none');
  });

  it('prioritizes approval, then suggestions, then the voice hint', () => {
    expect(
      chatDockKind({ ...base, needsInputCount: 2, suggestionCount: 1, voiceHintVisible: true })
    ).toBe('approval');
    expect(chatDockKind({ ...base, suggestionCount: 1, voiceHintVisible: true })).toBe(
      'suggestions'
    );
    expect(chatDockKind({ ...base, voiceHintVisible: true })).toBe('voice-hint');
    expect(chatDockKind(base)).toBe('none');
  });
});

describe('latestSuggestions', () => {
  it('keeps only the latest reply chips', () => {
    expect(
      latestSuggestions([
        { suggestions: ['old'] },
        { suggestions: [] },
        { suggestions: ['new 1', 'new 2'] },
      ])
    ).toEqual(['new 1', 'new 2']);
    expect(latestSuggestions([{ suggestions: [] }])).toEqual([]);
  });
});

describe('shouldShowApprovalBanner', () => {
  it('shows only when a pending card is off screen', () => {
    expect(shouldShowApprovalBanner({ pendingInConversation: 1, atBottom: false })).toBe(true);
    expect(shouldShowApprovalBanner({ pendingInConversation: 1, atBottom: true })).toBe(false);
    expect(shouldShowApprovalBanner({ pendingInConversation: 0, atBottom: false })).toBe(false);
  });
});
