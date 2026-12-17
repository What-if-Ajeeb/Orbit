export type ChatDockKind = 'none' | 'approval' | 'suggestions' | 'voice-hint';

export function chatDockKind({
  hidden,
  needsInputCount,
  suggestionCount,
  voiceHintVisible,
}: {
  hidden: boolean;
  needsInputCount: number;
  suggestionCount: number;
  voiceHintVisible: boolean;
}): ChatDockKind {
  if (hidden) return 'none';
  if (needsInputCount > 0) return 'approval';
  if (suggestionCount > 0) return 'suggestions';
  if (voiceHintVisible) return 'voice-hint';
  return 'none';
}

/** Only the latest reply's chips belong in the rail. */
export function latestSuggestions(
  rows: readonly { suggestions: string[] }[]
): string[] {
  return [...rows].reverse().find((row) => row.suggestions.length > 0)?.suggestions ?? [];
}

/** The approval banner only helps when its card is not the visible exchange. */
export function shouldShowApprovalBanner({
  pendingInConversation,
  atBottom,
}: {
  pendingInConversation: number;
  atBottom: boolean;
}): boolean {
  return pendingInConversation > 0 && !atBottom;
}
