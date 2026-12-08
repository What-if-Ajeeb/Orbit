import { describe, expect, it } from 'vitest';

import { userContentWithAttachmentFallback } from '@/engine/ai/attachment-content';
import type { LlmAttachment } from '@/engine/ai/types';

function image(name = 'photo.jpg'): LlmAttachment {
  return { name, kind: 'image', mimeType: 'image/jpeg', data: 'base64' };
}

function document(name = 'notes.txt'): LlmAttachment {
  return { name, kind: 'document', mimeType: 'text/plain', data: 'Meeting notes' };
}

describe('userContentWithAttachmentFallback', () => {
  it('leaves user-provided text untouched', () => {
    expect(userContentWithAttachmentFallback('See this', [image()])).toBe('See this');
  });

  it('describes image-only turns without embedding base64', () => {
    expect(userContentWithAttachmentFallback('  ', [image()])).toBe('[Attached image: photo.jpg]');
  });

  it('uses the provider document text for document-only turns', () => {
    expect(userContentWithAttachmentFallback('', [document()])).toBe(
      '[Attached document: notes.txt]\nMeeting notes'
    );
  });

  it('keeps mixed turns concise so providers append document text once', () => {
    expect(userContentWithAttachmentFallback('', [image(), document()])).toBe(
      '[Attached image: photo.jpg]'
    );
  });

  it('avoids an empty history entry when no payload is attached', () => {
    expect(userContentWithAttachmentFallback('')).toBe('(see attachment)');
  });
});
