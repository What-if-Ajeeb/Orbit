import { describe, expect, it } from 'vitest';

import {
  APP_ACTION_INTEGRATION,
  type AppActionPayload,
} from '@/engine/app-connector/action-integration';

function payload(overrides: Partial<AppActionPayload> = {}): AppActionPayload {
  return {
    actionId: 'app_action_1',
    packageName: 'com.example.chat',
    appName: 'Example Chat',
    action: 'send_message',
    recipient: '+15550102000',
    body: 'Hello there',
    intentSpec: {
      action: 'android.intent.action.SENDTO',
      packageName: 'com.example.chat',
      dataUri: 'smsto:+15550102000',
      extras: { sms_body: 'Hello there' },
    },
    resolution: {
      packageName: 'com.example.chat',
      activityName: '.Compose',
      label: 'Example Chat',
    },
    userSteps: ['Review the message and tap Send.'],
    requiresConfirmation: true,
    ...overrides,
  };
}

describe('app action integration', () => {
  it('accepts a complete payload bound to one app and intent', () => {
    expect(APP_ACTION_INTEGRATION.validate(payload())).toBeNull();
  });

  it('rejects an intent that does not match the selected app', () => {
    expect(
      APP_ACTION_INTEGRATION.validate(
        payload({
          intentSpec: {
            action: 'android.intent.action.SEND',
            packageName: 'com.other.app',
          },
        })
      )
    ).toBe('The exact intent is missing or does not match the app.');
  });

  it('rejects a message with no text', () => {
    expect(APP_ACTION_INTEGRATION.validate(payload({ body: '' }))).toBe(
      'Write the message first.'
    );
  });

  it('describes the resolved app, recipient and exact text', () => {
    const display = APP_ACTION_INTEGRATION.describe(payload());

    expect(display.title).toBe('Send a message with Example Chat');
    expect(display.target).toBe('+15550102000');
    expect(display.lines).toContain('App: Example Chat (com.example.chat)');
    expect(display.lines).toContain('To: +15550102000');
    expect(display.lines).toContain('Text: Hello there');
    expect(display.lines).toContain(
      'You finish this in Example Chat. ORBIT cannot send it for you.'
    );
  });

  it('passes the exact card id and intent to the executing tool', () => {
    const args = APP_ACTION_INTEGRATION.buildArgs(payload());

    expect(args).toMatchObject({
      actionId: 'app_action_1',
      packageName: 'com.example.chat',
      action: 'send_message',
      requiresConfirmation: true,
    });
    expect(args.intentSpec).toEqual(payload().intentSpec);
  });
});
