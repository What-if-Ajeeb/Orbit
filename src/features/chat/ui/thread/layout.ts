/** Thread spacing scale: 4 / 8 / 12 / 16 / 24. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;

export const gap = {
  inRun: 4,
  betweenRuns: 16,
  messageToCard: 8,
  cardToActions: 4,
  actionsToChips: 12,
} as const;

export const column = {
  phoneGutter: 16,
  tabletMaxWidth: 720,
  cardRightGutter: 24,
} as const;

export const cardRadius = 20;
export const chipRadius = 999;
export const bubbleTailRadius = 8;

export const bubbleWidth = {
  assistant: '86%',
  user: '80%',
} as const;

/** One width for every card under an assistant message. */
export function cardMaxWidth(columnWidth: number): number {
  return Math.max(0, columnWidth - column.cardRightGutter);
}

/** 4dp inside a same-sender run, 16dp between runs. */
export function runGap(sameRun: boolean): number {
  return sameRun ? gap.inRun : gap.betweenRuns;
}

/** Fixed slot order; tests pin it. */
export const messageBlockSlots = [
  'context',
  'body',
  'cards',
  'work',
  'actions',
  'followups',
] as const;
