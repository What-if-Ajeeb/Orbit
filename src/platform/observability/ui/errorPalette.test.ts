import { describe, expect, it } from 'vitest';

import { redactCrashText } from './errorPalette';

describe('redactCrashText', () => {
  it('removes tokens, emails, phones, home paths, cards and chat content', () => {
    const raw = [
      'token sk-abcdefghijklmnop',
      'email maya@example.com',
      'phone +91 98765 43210',
      'home /home/giri/secret.txt',
      'win C:\\Users\\giri\\file.txt',
      'card 4111 1111 1111 1111',
      'content: "Let us meet at the pier"',
    ].join(' ');
    const safe = redactCrashText(raw);

    for (const secret of [
      'sk-abcdefghijklmnop',
      'maya@example.com',
      '+91 98765 43210',
      '/home/giri/secret.txt',
      'C:\\Users\\giri\\file.txt',
      '4111 1111 1111 1111',
      'Let us meet at the pier',
    ]) {
      expect(safe).not.toContain(secret);
    }

    expect(safe).toContain('[redacted');
  });
});
