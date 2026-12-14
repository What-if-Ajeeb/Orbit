import { voiceStatusLine } from './voiceStatusLine';

describe('voiceStatusLine', () => {
  it.each([
    ['listening', 'Listening'],
    ['speaking', 'Speaking'],
    ['paused', 'Paused'],
  ] as const)('names the %s phase', (phase, expected) => {
    expect(voiceStatusLine(phase)).toBe(expected);
  });

  it('maps a tool name to friendly copy and never shows the name', () => {
    const line = voiceStatusLine('thinking', 'web_search');

    expect(line).toBe('Searching the web');
    expect(line).not.toContain('web_search');
  });

  it('falls back to a calm working line', () => {
    expect(voiceStatusLine('thinking')).toBe('Working on it…');
    expect(voiceStatusLine('thinking', 'unknown_tool')).toBe('Working on it…');
  });
});
