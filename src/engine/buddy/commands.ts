/**
 * Buddy composer keywords (local unless the user asks for a Soul).
 *
 * Parsing is pure: the caller owns storage, announcements and UI. A matched
 * command is never sent to the agent or written to chat. Hashtag keywords such
 * as `#buddy-on` are the primary interface; legacy `/buddy ...` commands remain
 * accepted as aliases. Only the explicit `soul` command may ask the narrow
 * Buddy AI route for one short quirk.
 */

export type BuddyCommandKind =
  | 'open'
  | 'card'
  | 'off'
  | 'on'
  | 'mute'
  | 'unmute'
  | 'minimal'
  | 'full'
  | 'pet'
  | 'feed'
  | 'play'
  | 'train'
  | 'voice'
  | 'soul'
  | 'profile'
  | 'collection'
  | 'customize'
  | 'evolve'
  | 'progress'
  | 'reactions'
  | 'tree'
  | 'status'
  | 'context'
  | 'help'
  | 'unsupported';

export interface BuddyCommand {
  kind: BuddyCommandKind;
  raw: string;
}

export const BUDDY_COMMAND_HINTS = [
  { command: '#buddy-on', description: 'Show Buddy in chat' },
  { command: '#buddy-off', description: 'Hide Buddy in chat' },
  { command: '#buddy-help', description: 'All Buddy keywords' },
  { command: '#buddy-pet', description: 'Pet Buddy' },
  { command: '#buddy-feed', description: 'Feed Buddy' },
  { command: '#buddy-play', description: 'Play with Buddy' },
  { command: '#buddy-train', description: 'Train Buddy' },
  { command: '#buddy-voice', description: 'Hear Buddy' },
  { command: '#buddy-profile', description: 'Buddy profile' },
  { command: '#buddy-collection', description: 'Buddy collection' },
  { command: '#buddy-customize', description: 'Customize Buddy' },
  { command: '#buddy-evolve', description: 'Evolve Buddy' },
  { command: '#buddy-progress', description: 'Buddy progress' },
  { command: '#buddy-tree', description: 'Evolution tree' },
  { command: '#buddy-reactions', description: 'Reaction history' },
  { command: '#buddy-status', description: 'Buddy overview' },
  { command: '#buddy-card', description: 'Open Buddy card' },
  { command: '#buddy-soul', description: 'Ask AI for a soul' },
  { command: '#buddy-mute', description: 'Mute reactions' },
  { command: '#buddy-unmute', description: 'Restore reactions' },
] as const;

/** All supported forms, used for the local unsupported-command hint. */
export const BUDDY_COMMAND_LIST = [
  '#buddy-on',
  '#buddy-off',
  '#buddy-help',
  '#buddy-status',
  '#buddy-card',
  '#buddy-soul',
  '#buddy-pet',
  '#buddy-feed',
  '#buddy-play',
  '#buddy-train',
  '#buddy-voice',
  '#buddy-profile',
  '#buddy-collection',
  '#buddy-customize',
  '#buddy-evolve',
  '#buddy-progress',
  '#buddy-reactions',
  '#buddy-tree',
  '#buddy-context',
  '#buddy-mute',
  '#buddy-unmute',
  '#buddy-minimal',
  '#buddy-full',
] as const;

const COMMAND_BY_KEYWORD: Record<string, BuddyCommandKind> = {
  '': 'open',
  card: 'card',
  open: 'open',
  home: 'open',
  off: 'off',
  disable: 'off',
  on: 'on',
  enable: 'on',
  mute: 'mute',
  unmute: 'unmute',
  minimal: 'minimal',
  full: 'full',
  pet: 'pet',
  feed: 'feed',
  play: 'play',
  train: 'train',
  voice: 'voice',
  speak: 'voice',
  soul: 'soul',
  profile: 'profile',
  collection: 'collection',
  customize: 'customize',
  outfit: 'customize',
  evolve: 'evolve',
  evolution: 'evolve',
  progress: 'progress',
  achievements: 'progress',
  reactions: 'reactions',
  history: 'reactions',
  tree: 'tree',
  species: 'tree',
  status: 'status',
  overview: 'status',
  context: 'context',
  'chat-context': 'context',
  help: 'help',
  commands: 'help',
};

/** Returns null for ordinary text and unrelated slash/hashtag messages. */
export function parseBuddyCommand(input: string): BuddyCommand | null {
  const raw = input.trim();
  if (!raw.startsWith('/') && !raw.startsWith('#')) return null;

  let argument: string;
  if (raw.startsWith('#')) {
    if (!/^#buddy(?:$|[-_\s])/i.test(raw)) return null;
    argument = raw.slice('#buddy'.length).replace(/^[-_\s]+/, '').trim();
  } else {
    const [head, ...tail] = raw.split(/\s+/);
    if (head?.toLowerCase() !== '/buddy') return null;
    argument = tail.join(' ').trim();
  }

  const keyword = argument.toLowerCase().replace(/[\s_]+/g, '-');
  const kind = COMMAND_BY_KEYWORD[keyword];
  if (!kind) return { kind: 'unsupported', raw };
  return { kind, raw };
}
