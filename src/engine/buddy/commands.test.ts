import { describe, expect, it } from 'vitest';

import {
  BUDDY_COMMAND_HINTS,
  BUDDY_COMMAND_LIST,
  parseBuddyCommand,
} from '@/engine/buddy/commands';

describe('parseBuddyCommand', () => {
  it('ignores plain chat and unrelated slash/hashtag messages', () => {
    expect(parseBuddyCommand('please refactor this')).toBeNull();
    expect(parseBuddyCommand('/help')).toBeNull();
    expect(parseBuddyCommand('#general')).toBeNull();
    expect(parseBuddyCommand('#buddyish')).toBeNull();
  });

  it('recognises every supported hashtag keyword, ignoring case and spacing', () => {
    expect(parseBuddyCommand('#buddy')).toMatchObject({ kind: 'open' });
    expect(parseBuddyCommand('#buddy-on')).toMatchObject({ kind: 'on' });
    expect(parseBuddyCommand('#BUDDY-OFF')).toMatchObject({ kind: 'off' });
    expect(parseBuddyCommand('#buddy_pet')).toMatchObject({ kind: 'pet' });
    expect(parseBuddyCommand('#buddy feed')).toMatchObject({ kind: 'feed' });
    expect(parseBuddyCommand('#buddy-play')).toMatchObject({ kind: 'play' });
    expect(parseBuddyCommand('#buddy-train')).toMatchObject({ kind: 'train' });
    expect(parseBuddyCommand('#buddy-voice')).toMatchObject({ kind: 'voice' });
    expect(parseBuddyCommand('#buddy-soul')).toMatchObject({ kind: 'soul' });
    expect(parseBuddyCommand('#buddy-profile')).toMatchObject({ kind: 'profile' });
    expect(parseBuddyCommand('#buddy-collection')).toMatchObject({ kind: 'collection' });
    expect(parseBuddyCommand('#buddy-customize')).toMatchObject({ kind: 'customize' });
    expect(parseBuddyCommand('#buddy-evolve')).toMatchObject({ kind: 'evolve' });
    expect(parseBuddyCommand('#buddy-progress')).toMatchObject({ kind: 'progress' });
    expect(parseBuddyCommand('#buddy-reactions')).toMatchObject({ kind: 'reactions' });
    expect(parseBuddyCommand('#buddy-tree')).toMatchObject({ kind: 'tree' });
    expect(parseBuddyCommand('#buddy-status')).toMatchObject({ kind: 'status' });
    expect(parseBuddyCommand('#buddy-context')).toMatchObject({ kind: 'context' });
    expect(parseBuddyCommand('#buddy-mute')).toMatchObject({ kind: 'mute' });
    expect(parseBuddyCommand('#buddy-unmute')).toMatchObject({ kind: 'unmute' });
    expect(parseBuddyCommand('#buddy-minimal')).toMatchObject({ kind: 'minimal' });
    expect(parseBuddyCommand('#buddy-full')).toMatchObject({ kind: 'full' });
    expect(parseBuddyCommand('#buddy-help')).toMatchObject({ kind: 'help' });
    expect(parseBuddyCommand('#buddy-card')).toMatchObject({ kind: 'card' });
  });

  it('keeps legacy /buddy commands as aliases', () => {
    expect(parseBuddyCommand('/buddy')).toMatchObject({ kind: 'open' });
    expect(parseBuddyCommand('/BUDDY   CARD')).toMatchObject({ kind: 'card' });
    expect(parseBuddyCommand('  /BUDDY   OFF  ')).toMatchObject({ kind: 'off' });
    expect(parseBuddyCommand('/buddy on')).toMatchObject({ kind: 'on' });
    expect(parseBuddyCommand('/buddy pet')).toMatchObject({ kind: 'pet' });
    expect(parseBuddyCommand('/buddy mute')).toMatchObject({ kind: 'mute' });
    expect(parseBuddyCommand('/buddy unmute')).toMatchObject({ kind: 'unmute' });
    expect(parseBuddyCommand('/BUDDY   SOUL')).toMatchObject({ kind: 'soul' });
  });

  it('keeps unknown buddy forms local and unsupported', () => {
    expect(parseBuddyCommand('#buddy-dance')).toMatchObject({ kind: 'unsupported' });
    expect(parseBuddyCommand('/buddy pet twice')).toMatchObject({ kind: 'unsupported' });
  });

  it('exposes the hashtag hint list and the full local command list', () => {
    expect(BUDDY_COMMAND_HINTS[0]?.command).toBe('#buddy-on');
    expect(BUDDY_COMMAND_HINTS.map((hint) => hint.command)).toContain('#buddy-off');
    expect(BUDDY_COMMAND_HINTS.map((hint) => hint.command)).toContain('#buddy-help');
    expect(BUDDY_COMMAND_LIST).toContain('#buddy-on');
    expect(BUDDY_COMMAND_LIST).toContain('#buddy-off');
    expect(BUDDY_COMMAND_LIST).toContain('#buddy-pet');
    expect(BUDDY_COMMAND_LIST).toContain('#buddy-soul');
    expect(BUDDY_COMMAND_LIST).toContain('#buddy-voice');
    expect(BUDDY_COMMAND_LIST).toContain('#buddy-context');
  });
});
