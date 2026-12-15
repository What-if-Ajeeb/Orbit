import { describe, expect, it, vi } from 'vitest';

import type { AiSettings } from '@/engine/ai/settings';
import type { ChatAttachment } from '@/engine/chat/chat';

import {
  buddyAddressNames,
  buddyDisplayName,
  describeAiMode,
  hybridStateLabel,
  isNearBottom,
  lastIndexWhere,
  taskStatusLabel,
  toPickedAttachment,
} from './chatViewHelpers';

vi.mock('@/engine/buddy/species', () => ({
  getForm: (id: string) => (id === 'form_1' ? { name: 'Fox' } : null),
  getSpecies: (id: string) => (id === 'species_1' ? { name: 'Red fox' } : null),
}));

vi.mock('@/engine/ai/settings', () => ({
  isAiConfigured: (settings: { baseUrl?: string }) => Boolean(settings.baseUrl),
}));

describe('chatViewHelpers', () => {
  it('finds the last matching index', () => {
    expect(lastIndexWhere([1, 2, 3, 2], (item) => item === 2)).toBe(3);
    expect(lastIndexWhere([1, 2, 3], (item) => item === 9)).toBe(-1);
  });

  it.each([
    ['completed', 'completed'],
    ['needs_review', 'needs review'],
    ['cancelled', 'cancelled'],
    ['failed', 'failed'],
    ['awaiting_approval', 'awaiting approval'],
  ] as const)('labels task status %s', (status, expected) => {
    expect(taskStatusLabel(status)).toBe(expected);
  });

  it('formats hybrid state and handles missing data', () => {
    expect(hybridStateLabel(undefined)).toBeNull();
    expect(hybridStateLabel('WAITING_FOR_INPUT' as never)).toBe('waiting for input');
  });

  it('builds Buddy display and address names', () => {
    const buddy = {
      nickname: ' Kiko ',
      currentFormId: 'form_1',
      speciesId: 'species_1',
    } as never;

    expect(buddyDisplayName(buddy)).toBe('Kiko');
    expect(buddyAddressNames(buddy)).toEqual(['Kiko', 'Fox', 'Red fox']);
    expect(buddyAddressNames(null)).toEqual([]);
  });

  it('describes a configured and unconfigured AI mode', () => {
    const configured = {
      provider: 'ollama',
      mode: 'local',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'local-model',
      apiKey: '',
    } as AiSettings;

    expect(describeAiMode(configured)).toBe('Ollama · local-model');
    expect(describeAiMode({ ...configured, baseUrl: '' })).toBe('Local mode');
    expect(describeAiMode({ ...configured, model: '  ' })).toBe('Ollama');
  });

  it('converts a chat attachment to a picked attachment', () => {
    const attachment: ChatAttachment = {
      id: 'att_1',
      name: 'notes.txt',
      kind: 'document',
      mimeType: 'text/plain',
      uri: 'file:///notes.txt',
      size: 42,
      textPreview: 'hello',
    };

    expect(toPickedAttachment(attachment)).toEqual({
      id: 'att_1',
      name: 'notes.txt',
      kind: 'document',
      mimeType: 'text/plain',
      uri: 'file:///notes.txt',
      size: 42,
      data: 'hello',
    });
  });

  it('detects when the list is near the bottom', () => {
    const event = (contentHeight: number, visible: number, offset: number) =>
      ({
        nativeEvent: {
          contentOffset: { y: offset },
          contentSize: { height: contentHeight },
          layoutMeasurement: { height: visible },
        },
      }) as never;

    expect(isNearBottom(event(1000, 400, 560))).toBe(true);
    expect(isNearBottom(event(1000, 400, 500))).toBe(false);
  });
});
