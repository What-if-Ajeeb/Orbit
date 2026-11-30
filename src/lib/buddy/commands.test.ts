import { describe, expect, it } from 'vitest';

import { BUDDY_COMMAND_HINTS, parseBuddyCommand } from './commands';

describe('parseBuddyCommand', () => {
  it('ignores plain chat and unrelated slash commands', () => {
    expect(parseBuddyCommand('please refactor this')).toBeNull();
    expect(parseBuddyCommand('/help')).toBeNull();
  });

  it('recognises the three supported commands, ignoring case and spacing', () => {
    expect(parseBuddyCommand('/buddy')).toMatchObject({ kind: 'open' });
    expect(parseBuddyCommand('  /BUDDY   OFF  ')).toMatchObject({ kind: 'off' });
    expect(parseBuddyCommand('/buddy on')).toMatchObject({ kind: 'on' });
  });

  it('marks other /buddy forms as local-only unsupported commands', () => {
    expect(parseBuddyCommand('/buddy pet')).toMatchObject({ kind: 'unsupported' });
    expect(parseBuddyCommand('/buddy status')).toMatchObject({ kind: 'unsupported' });
  });

  it('exposes the small slash hint list', () => {
    expect(BUDDY_COMMAND_HINTS.map((hint) => hint.command)).toEqual([
      '/buddy',
      '/buddy off',
      '/buddy on',
    ]);
  });
});
