/**
 * Local, deterministic reaction copy.
 *
 * Every action line is drawn from a per-species pool. Every comment is rendered
 * from a closed placeholder vocabulary filled only with sanitized Buddy event
 * fields (event kind, tool category, counts, outcome, duration and bounded
 * enums). Agent titles, arguments, results, paths, URLs and file names never
 * reach this module, and no AI or network call is involved.
 */

import type { BuddyCharacterProfile } from '@/engine/buddy/characters/profiles';
import { sanitizeToolName, type BuddyAgentEvent, type BuddyEventType } from '@/engine/buddy/events';
import type { UserBuddy } from '@/engine/buddy/types';

export const REACTION_EVENT_TYPES: BuddyEventType[] = [
  'task_created',
  'task_started',
  'task_progress',
  'tool_started',
  'tool_completed',
  'approval_required',
  'task_waiting',
  'task_completed',
  'task_failed',
  'agent_idle',
  'user_interaction',
  'assistant_finished',
  'approval_granted',
  'approval_denied',
  'error',
  'addressed_by_name',
];

export type ReactionTone = 'default' | 'attention';

export interface ReactionText {
  templateId: string;
  action: string;
  comment: string;
  message: string;
  tone: ReactionTone;
}

type ToolCategory = 'file' | 'search' | 'network' | 'code' | 'shell' | 'plugin' | 'tool';

export type ReactionFactSlot =
  | 'count'
  | 'toolCategory'
  | 'outcome'
  | 'duration'
  | 'priority'
  | 'progress'
  | 'waitReason'
  | 'reason'
  | 'interaction'
  | 'toolsSuffix'
  | 'errorKind';

export type ReactionFacts = Partial<Record<ReactionFactSlot, string>>;

const MAX_COMMENT_CHARS = 140;

/** Three motions per species, including Kiko's fox-specific moves. */
const SPECIES_MOTIONS: Record<string, readonly string[]> = {
  fox: ['perks up', 'flicks its tail', 'tilts its head'],
  raven: ['ruffles its feathers', 'cocks its head', 'hops once'],
  owl: ['turns its head', 'blinks slowly', 'spreads a wing'],
  bear: ['shifts its weight', 'sniffs the air', 'pats a paw'],
  wolf: ['pricks its ears', 'paces a step', 'looks alert'],
  deer: ['lifts its head', 'twitches an ear', 'steps lightly'],
  labrador: ['wags its tail', 'perks its ears', 'bounds once'],
  dolphin: ['clicks softly', 'surfaces', 'flicks its fin'],
  beaver: ['taps a paw', 'twitches its whiskers', 'straightens up'],
  elephant: ['flaps an ear', 'curls its trunk', 'rocks gently'],
  lion: ['lifts its chin', 'swishes its tail', 'squares up'],
  'golden-retriever': ['wags its tail', 'drops its gaze', 'nudges forward'],
  cat: ['twitches its tail', 'squints', 'curls its paws'],
  panda: ['blinks', 'rolls a paw', 'leans forward'],
  cheetah: ['tenses its shoulders', 'scans ahead', 'taps a paw'],
  parrot: ['ruffles its feathers', 'tilts its head', 'chirps once'],
};

const EVENT_CUES: Record<BuddyEventType, readonly string[]> = {
  task_created: ['spots a new task', 'sizes up a fresh task'],
  task_started: ['starts the work', 'settles in to work'],
  task_progress: ['logs another step', 'keeps the thread moving'],
  tool_started: ['opens a check', 'starts a check'],
  tool_completed: ['closes a check', 'finishes a check'],
  approval_required: ['waits for permission', 'pauses for a decision'],
  task_waiting: ['holds position', 'waits for the next signal'],
  task_completed: ['celebrates the finish', 'marks the finish'],
  task_failed: ['takes a setback in stride', 'regroups after a miss'],
  agent_idle: ['settles into the quiet', 'looks up from the quiet'],
  user_interaction: ['notices you', 'turns toward you'],
  assistant_finished: ['finishes the reply', 'wraps up the answer'],
  approval_granted: ['sees the green light', 'welcomes the go-ahead'],
  approval_denied: ['respects the boundary', 'holds steady after the no'],
  error: ['catches a stumble', 'steady after an error'],
  addressed_by_name: ['perks up at its name', 'turns toward your call'],
};

/**
 * Comments are templates over allowlisted slots only. Unknown placeholders are
 * dropped by the renderer, so a new fact can never smuggle raw event data in.
 */
export const REACTION_COMMENT_TEMPLATES: Record<BuddyEventType, readonly string[]> = {
  task_created: [
    '{{count}} task is logged with {{priority}} priority.',
    'A new item is on the board. No details shared.',
  ],
  task_started: ['{{count}} task is underway.', 'Work has started at a {{duration}} pace.'],
  task_progress: ['{{count}} step is logged.', 'Progress is {{progress}}.'],
  tool_started: [
    '{{count}} {{toolCategory}} check is starting.',
    'A {{toolCategory}} check is under way.',
  ],
  tool_completed: [
    '{{count}} {{toolCategory}} check finished {{outcome}}.',
    '{{toolCategory}} check was {{duration}} and ended {{outcome}}.',
  ],
  approval_required: [
    '{{count}} {{toolCategory}} step is waiting for approval.',
    'Approval is needed for a {{reason}} reason. Nothing moves yet.',
  ],
  task_waiting: [
    'The task is waiting on {{waitReason}}.',
    'Holding at a {{waitReason}} checkpoint.',
  ],
  task_completed: [
    '{{count}} task is done and {{outcome}}.',
    'Task finished at {{priority}} priority, {{outcome}}.',
  ],
  task_failed: [
    'The task stopped {{outcome}}.',
    '{{count}} setback recorded. We can regroup.',
  ],
  agent_idle: ['The workspace is quiet.', 'No active work is in progress.'],
  user_interaction: ['{{interaction}} noted.', 'Thanks for the check-in.'],
  assistant_finished: [
    'The reply is ready{{toolsSuffix}}.',
    'Turn finished{{toolsSuffix}}. Nothing else is pending.',
  ],
  approval_granted: ['Approval was granted for a {{toolCategory}} step.', 'Green light received. Nothing else changed.'],
  approval_denied: ['Approval was denied for a {{toolCategory}} step.', 'The action stayed blocked. Nothing moved.'],
  error: ['A {{errorKind}} error surfaced. Details stay hidden.', 'Something slipped, but the workspace is safe.'],
  addressed_by_name: ['You called, so I am listening.', 'Right here. What is on your mind?'],
};

export const REACTION_FACT_SLOTS: ReactionFactSlot[] = [
  'count',
  'toolCategory',
  'outcome',
  'duration',
  'priority',
  'progress',
  'waitReason',
  'reason',
  'interaction',
  'toolsSuffix',
  'errorKind',
];

const SAFE_VALUES: Record<ReactionFactSlot, Record<string, string>> = {
  count: { one: 'One', another: 'Another' },
  toolCategory: {
    file: 'file',
    search: 'search',
    network: 'network',
    code: 'code',
    shell: 'shell',
    plugin: 'plugin',
    tool: 'tool',
  },
  outcome: {
    success: 'cleanly',
    failure: 'with a snag',
    denied: 'after a hold',
    verified: 'verified',
    unverified: 'unverified',
    failed: 'with a miss',
    cancelled: 'after a stop',
    blocked: 'at a block',
  },
  duration: { fast: 'quick', normal: 'steady', slow: 'slow' },
  priority: { low: 'low', normal: 'normal', high: 'high' },
  progress: { step: 'steady', verifying: 'in review', retry: 'after a retry' },
  waitReason: { approval: 'approval', review: 'review', blocked: 'blocked' },
  reason: { risk: 'risk', policy: 'policy', scope: 'scope' },
  interaction: {
    chat_message: 'Chat message',
    buddy_chat: 'Buddy chat',
    buddy_tap: 'Tap',
    play: 'Play',
    feed: 'Feed',
    pet: 'Pet',
    train: 'Training',
  },
  toolsSuffix: { yes: ' after using tools', no: '' },
  errorKind: { provider: 'provider', tool: 'tool', turn: 'turn', save: 'save' },
};

function stableHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Coarse, non-reversible classification; the original tool name is never shown. */
export function reactionToolCategory(raw: string | null | undefined): ToolCategory {
  const name = sanitizeToolName(raw).toLowerCase();
  if (/(file|read|write|edit|glob|path|attach)/.test(name)) return 'file';
  if (/(search|find|grep|query|lookup)/.test(name)) return 'search';
  if (/(http|fetch|request|network|url|web)/.test(name)) return 'network';
  if (/(shell|exec|command|bash|process)/.test(name)) return 'shell';
  if (/(plugin|mcp)/.test(name)) return 'plugin';
  if (/(code|git|patch|diff|compile)/.test(name)) return 'code';
  return 'tool';
}

function factsFor(event: BuddyAgentEvent): ReactionFacts {
  switch (event.type) {
    case 'task_created':
      return { count: 'one', priority: event.priorityBucket };
    case 'task_started':
      return { count: 'one', duration: 'normal' };
    case 'task_progress':
      return { count: 'another', progress: event.progressKind };
    case 'tool_started':
      return { count: 'one', toolCategory: reactionToolCategory(event.toolName) };
    case 'tool_completed':
      return {
        count: 'one',
        toolCategory: reactionToolCategory(event.toolName),
        outcome: event.outcome,
        duration: event.durationBucket,
      };
    case 'approval_required':
      return { count: 'one', toolCategory: reactionToolCategory(event.toolName), reason: event.reasonCode };
    case 'task_waiting':
      return { waitReason: event.waitReason };
    case 'task_completed':
      return {
        count: 'one',
        priority: event.priorityBucket,
        outcome: event.verified ? 'verified' : 'unverified',
      };
    case 'task_failed':
      return { outcome: event.failureKind };
    case 'agent_idle':
      return {};
    case 'user_interaction':
      return { interaction: event.interaction };
    case 'assistant_finished':
      return { toolsSuffix: event.hadTools ? 'yes' : 'no' };
    case 'approval_granted':
    case 'approval_denied':
      return { toolCategory: reactionToolCategory(event.toolName) };
    case 'error':
      return { errorKind: event.errorKind };
    case 'addressed_by_name':
      return {};
  }
}

function renderComment(template: string, facts: ReactionFacts): string {
  const rendered = template.replace(/\{\{([a-zA-Z]+)\}\}/g, (_match, key: string) => {
    const slot = key as ReactionFactSlot;
    const value = facts[slot];
    return value ? SAFE_VALUES[slot]?.[value] ?? '' : '';
  });
  const collapsed = rendered.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= MAX_COMMENT_CHARS) return collapsed;
  return `${collapsed.slice(0, MAX_COMMENT_CHARS - 1).trimEnd()}…`;
}

function toneFor(event: BuddyAgentEvent): ReactionTone {
  return event.type === 'approval_required' ||
    event.type === 'approval_denied' ||
    event.type === 'task_failed' ||
    event.type === 'error'
    ? 'attention'
    : 'default';
}

/**
 * Builds the docked sprite's action and comment. Passing the previously shown
 * template id advances the deterministic variant so two consecutive reactions
 * never use the same line.
 */
export function buildReactionText(
  event: BuddyAgentEvent,
  profile: BuddyCharacterProfile,
  buddy: UserBuddy,
  previousTemplateId?: string
): ReactionText {
  const motions = SPECIES_MOTIONS[profile.speciesId] ?? SPECIES_MOTIONS.fox!;
  const cues = EVENT_CUES[event.type];
  const comments = REACTION_COMMENT_TEMPLATES[event.type];
  const variantCount = motions.length * cues.length * comments.length;
  const templateIdAt = (variant: number) => `${event.type}:${variant}`;

  let variant = stableHash(`${buddy.id}:${event.eventKey}:buddy-reaction-v1`) % variantCount;
  if (previousTemplateId && templateIdAt(variant) === previousTemplateId) {
    variant = (variant + 1) % variantCount;
  }

  const motion = motions[Math.floor(variant / (cues.length * comments.length)) % motions.length]!;
  const cue = cues[Math.floor(variant / comments.length) % cues.length]!;
  const commentTemplate = comments[variant % comments.length]!;
  const displayName = buddy.nickname?.trim() || profile.name;
  const action = `${displayName} ${motion} — ${cue}.`;
  const comment = renderComment(commentTemplate, factsFor(event));

  return {
    templateId: templateIdAt(variant),
    action,
    comment,
    message: `${action} ${comment}`,
    tone: toneFor(event),
  };
}
