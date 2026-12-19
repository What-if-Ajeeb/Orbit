export type TriageMessage = {
  id: string;
  subject: string;
  from: string;
  date: string;
  body: string;
};

export type RankedMessage = TriageMessage & {
  urgency: number;
  needsReply: boolean;
  reasons: string[];
};

const URGENT = /\b(urgent|asap|today|tomorrow|deadline|overdue|payment|invoice|action required|important)\b/i;
const BULK = /(no-?reply|newsletter|notifications?@|marketing@)/i;
const QUESTION = /\?|\b(please|could you|can you|need|confirm)\b/i;

/** Deterministic triage score. Never drafts or sends. */
export function rankInbox(messages: readonly TriageMessage[], now: number): RankedMessage[] {
  return messages
    .map((message) => {
      const reasons: string[] = [];
      let urgency = 0;
      const age = now - Date.parse(message.date);

      if (URGENT.test(`${message.subject} ${message.body}`)) {
        urgency += 3;
        reasons.push('Urgent wording');
      }

      if (QUESTION.test(`${message.subject} ${message.body}`)) {
        urgency += 1;
        reasons.push('Looks like it needs an answer');
      }

      if (BULK.test(message.from)) {
        urgency -= 2;
        reasons.push('Bulk sender');
      }

      if (Number.isFinite(age) && age > 86_400_000) {
        urgency += 1;
        reasons.push('Older than a day');
      }

      return {
        ...message,
        urgency,
        needsReply: !BULK.test(message.from),
        reasons,
      };
    })
    .sort((left, right) => right.urgency - left.urgency || left.id.localeCompare(right.id));
}
