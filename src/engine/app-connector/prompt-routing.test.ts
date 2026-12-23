import { describe, expect, it } from 'vitest';

import {
  appQueryFromPrompt,
  isAppDirectedPrompt,
} from '@/engine/app-connector/prompt-routing';

describe('app-directed prompts', () => {
  it.each([
    'Open WhatsApp and find bhai',
    'Open WhatsApp',
    'Send a message to bhai on Telegram',
    'message bhai on signal',
    'Call mom',
    'Email the professor about the deadline',
    'Launch Aabb',
    'Open Chrome and search for DSA notes',
  ])('recognizes: %s', (text) => {
    expect(isAppDirectedPrompt(text)).toBe(true);
  });

  it.each([
    'Explain DSA linked lists',
    'Write a poem about rain',
    'open source documentation',
    'Open the settings',
    'Open the file I attached',
    'Review the GitHub pull request',
    'Prepare for the meeting',
    'Find information about Signal processing',
  ])('does not claim: %s', (text) => {
    expect(isAppDirectedPrompt(text)).toBe(false);
  });
});

describe('app query extraction', () => {
  it('prefers a known service over a greedy capture', () => {
    expect(appQueryFromPrompt('Open WhatsApp and find bhai')).toBe('WhatsApp');
    expect(appQueryFromPrompt('Send a message to bhai on Telegram')).toBe('Telegram');
    expect(appQueryFromPrompt('whatsapp bhai ko message karo')).toBe('WhatsApp');
  });

  it('distinguishes WhatsApp from WhatsApp Business', () => {
    expect(appQueryFromPrompt('Open WhatsApp Business')).toBe('WhatsApp Business');
  });

  it('returns a captured app name for an unknown app', () => {
    expect(appQueryFromPrompt('Launch Aabb and send hi')).toBe('Aabb');
  });

  it('returns null when no app is named', () => {
    expect(appQueryFromPrompt('open source documentation')).toBeNull();
    expect(appQueryFromPrompt('Explain DSA linked lists')).toBeNull();
    expect(appQueryFromPrompt('')).toBeNull();
  });
});
