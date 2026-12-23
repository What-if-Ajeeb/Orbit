import { describe, expect, it } from 'vitest';

import { matchApps, normalizeAppQuery } from '@/engine/app-connector/matching';
import type { RegisteredApp } from '@/engine/app-connector/types';

function app(overrides: Partial<RegisteredApp> = {}): RegisteredApp {
  return {
    packageName: 'com.example.app',
    appName: 'Example',
    category: 'app',
    actions: ['launch'],
    grantedActions: ['launch'],
    aliases: [],
    iconUri: null,
    systemApp: false,
    enabled: true,
    available: true,
    lastSeenAt: 1,
    ...overrides,
  };
}

const APPS = [
  app({ packageName: 'com.whatsapp', appName: 'WhatsApp' }),
  app({ packageName: 'com.whatsapp.w4b', appName: 'WhatsApp Business' }),
  app({ packageName: 'org.telegram.messenger', appName: 'Telegram' }),
  app({ packageName: 'com.google.android.gm', appName: 'Gmail', aliases: ['mail', 'inbox'] }),
  app({ packageName: 'com.example.notes', appName: 'Notes', aliases: ['aabb'] }),
];

describe('normalizeAppQuery', () => {
  it('lowercases, strips accents and punctuation', () => {
    expect(normalizeAppQuery('  WhatsApp! ')).toBe('whatsapp');
    expect(normalizeAppQuery('Café-app')).toBe('cafe app');
    expect(normalizeAppQuery('')).toBe('');
  });
});

describe('matchApps', () => {
  it('matches an exact app name', () => {
    const result = matchApps('Telegram', APPS);
    expect(result.best?.app.packageName).toBe('org.telegram.messenger');
    expect(result.needsDisambiguation).toBe(false);
  });

  it('matches a custom alias', () => {
    const result = matchApps('aabb', APPS);
    expect(result.best?.app.packageName).toBe('com.example.notes');
    expect(result.best?.matchedOn).toBe('alias');
  });

  it('tolerates a small typo', () => {
    const result = matchApps('whatsap', APPS);
    expect(result.candidates.map((match) => match.app.packageName)).toContain('com.whatsapp');
  });

  it('matches a package fragment', () => {
    const result = matchApps('org.telegram', APPS);
    expect(result.best?.app.packageName).toBe('org.telegram.messenger');
  });

  it('flags two close matches for disambiguation', () => {
    const result = matchApps('whatsapp', APPS);
    expect(result.candidates.length).toBeGreaterThan(1);
    expect(result.needsDisambiguation).toBe(true);
  });

  it('returns nothing for an unknown or empty query', () => {
    expect(matchApps('zzzzzz', APPS).candidates).toEqual([]);
    expect(matchApps('', APPS)).toEqual({
      best: null,
      candidates: [],
      needsDisambiguation: false,
    });
  });
});
