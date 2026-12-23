import { describe, expect, it } from 'vitest';

import {
  ANDROID_ACTIONS,
  ANDROID_CATEGORIES,
  ANDROID_EXTRAS,
  buildIntentCandidates,
  isPhoneLike,
  normalizePhone,
  requiresConfirmationFor,
  validateActionInput,
} from '@/engine/app-connector/intent';

const APP = { packageName: 'com.whatsapp', appName: 'WhatsApp' };

describe('intent building', () => {
  it('targets an app with an SMS intent first when a phone number is known', () => {
    const [sms, send] = buildIntentCandidates(
      { action: 'send_message', recipient: '+1 (555) 010-2000', body: 'Hello there' },
      APP
    );

    expect(sms.spec).toMatchObject({
      action: ANDROID_ACTIONS.sendTo,
      packageName: 'com.whatsapp',
      dataUri: 'smsto:+15550102000',
    });
    expect(sms.spec.extras?.[ANDROID_EXTRAS.smsBody]).toBe('Hello there');
    expect(sms.canSetRecipient).toBe(true);
    expect(send.spec.action).toBe(ANDROID_ACTIONS.send);
    expect(send.spec.mimeType).toBe('text/plain');
    expect(send.spec.extras?.[ANDROID_EXTRAS.text]).toBe('Hello there');
    expect(send.canSetRecipient).toBe(false);
  });

  it('falls back to a share-text intent without a phone number', () => {
    const candidates = buildIntentCandidates(
      { action: 'send_message', body: 'Hello there' },
      APP
    );

    expect(candidates).toHaveLength(1);
    expect(candidates[0].id).toBe('send-text');
    expect(candidates[0].userSteps.join(' ')).toContain('Choose the recipient');
  });

  it('encodes a mailto link and keeps an email fallback', () => {
    const [mailto, send] = buildIntentCandidates(
      {
        action: 'compose_email',
        recipient: 'person@example.com',
        subject: 'Weekly plan',
        body: 'Here is the plan.',
      },
      APP
    );

    expect(mailto.spec.action).toBe(ANDROID_ACTIONS.sendTo);
    expect(mailto.spec.dataUri).toBe(
      'mailto:person@example.com?subject=Weekly%20plan&body=Here%20is%20the%20plan.'
    );
    expect(send.spec.extras?.[ANDROID_EXTRAS.email]).toEqual(['person@example.com']);
  });

  it('only ever dials, never places a call', () => {
    const [dial] = buildIntentCandidates({ action: 'call', recipient: '+44 20 7946 0000' }, APP);

    expect(dial.spec.action).toBe(ANDROID_ACTIONS.dial);
    expect(dial.spec.dataUri).toBe('tel:+442079460000');
    expect(dial.spec.action).not.toBe('android.intent.action.CALL');
  });

  it('opens a link and launches the app with its launcher category', () => {
    const [view] = buildIntentCandidates(
      { action: 'open_url', url: 'https://orbit.example/docs' },
      APP
    );
    expect(view.spec).toMatchObject({
      action: ANDROID_ACTIONS.view,
      dataUri: 'https://orbit.example/docs',
      packageName: 'com.whatsapp',
    });

    const [launch] = buildIntentCandidates({ action: 'launch' }, APP);
    expect(launch.spec.action).toBe(ANDROID_ACTIONS.main);
    expect(launch.spec.categories).toEqual([ANDROID_CATEGORIES.launcher]);
  });
});

describe('validation and risk', () => {
  it('requires a message, a dialable number and a safe link', () => {
    expect(validateActionInput({ action: 'send_message' })).toBe('Write the message first.');
    expect(validateActionInput({ action: 'call', recipient: 'abc' })).toBe(
      'Enter a phone number to dial.'
    );
    expect(validateActionInput({ action: 'open_url', url: 'javascript:alert(1)' })).toBe(
      'Enter a valid http or https link.'
    );
    expect(validateActionInput({ action: 'send_message', body: 'Hi' })).toBeNull();
  });

  it('marks every hand-off except launch/open_url as needing confirmation', () => {
    expect(requiresConfirmationFor('send_message')).toBe(true);
    expect(requiresConfirmationFor('compose_email')).toBe(true);
    expect(requiresConfirmationFor('call')).toBe(true);
    expect(requiresConfirmationFor('share')).toBe(true);
    expect(requiresConfirmationFor('create_note')).toBe(true);
    expect(requiresConfirmationFor('open_url')).toBe(false);
    expect(requiresConfirmationFor('launch')).toBe(false);
  });

  it('normalizes phone numbers conservatively', () => {
    expect(normalizePhone(' +1 (555) 010-2000 ')).toBe('+15550102000');
    expect(isPhoneLike('+1 555 010 2000')).toBe(true);
    expect(isPhoneLike('hi')).toBe(false);
  });
});
