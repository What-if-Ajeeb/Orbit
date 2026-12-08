import { describe, expect, it } from 'vitest';

import {
  BUDDY_COMMAND_HINTS,
  BUDDY_COMMAND_LIST,
  parseBuddyCommand,
} from '@/engine/buddy/commands';

describe('parseBuddyCommand', () => {
  it('ignores plain chat and unrelated slash commands', () => {
    expect(parseBuddyCommand('please refactor this')).toBeNull();
    expect(parseBuddyCommand('/help')).toBeNull();
  });

  it('recognises every supported command, ignoring case and spacing', () => {
    expect(parseBuddyCommand('/buddy')).toMatchObject({ kind: 'open' });
    expect(parseBuddyCommand('/BUDDY   CARD')).toMatchObject({ kind: 'card' });
    expect(parseBuddyCommand('  /BUDDY   OFF  ')).toMatchObject({ kind: 'off' });
    expect(parseBuddyCommand('/buddy on')).toMatchObject({ kind: 'on' });
    expect(parseBuddyCommand('/buddy mute')).toMatchObject({ kind: 'mute' });
    expect(parseBuddyCommand('/buddy unmute')).toMatchObject({ kind: 'unmute' });
    expect(parseBuddyCommand('/buddy pet')).toMatchObject({ kind: 'pet' });
    expect(parseBuddyCommand('/BUDDY   SOUL')).toMatchObject({ kind: 'soul' });
  });

  it('keeps unknown /buddy forms local and unsupported', () => {
    expect(parseBuddyCommand('/buddy status')).toMatchObject({ kind: 'unsupported' });
    expect(parseBuddyCommand('/buddy pet twice')).toMatchObject({ kind: 'unsupported' });
  });

  it('exposes the small slash hint list and the full local command list', () => {
    expect(BUDDY_COMMAND_HINTS.map((hint) => hint.command)).toEqual([
      '/buddy',
      '/buddy pet',
      '/buddy mute',
      '/buddy unmute',
      '/buddy soul',
    ]);
    expect(BUDDY_COMMAND_LIST).toContain('/buddy off');
    expect(BUDDY_COMMAND_LIST).toContain('/buddy on');
    expect(BUDDY_COMMAND_LIST).toContain('/buddy pet');
    expect(BUDDY_COMMAND_LIST).toContain('/buddy soul');
  });
});
