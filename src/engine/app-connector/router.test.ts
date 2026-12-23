import { beforeEach, describe, expect, it } from 'vitest';

import { clearAppAdapters, registerAppAdapter } from '@/engine/app-connector/adapters';
import {
  executeRoutedAction,
  resolveAppAction,
  routeAppAction,
  type AppConnectorBridge,
  type AppConnectorPorts,
  type IntentEnvelope,
} from '@/engine/app-connector/router';
import type {
  DeepLinkTemplate,
  IntentSpec,
  RegisteredApp,
} from '@/engine/app-connector/types';

function app(overrides: Partial<RegisteredApp> = {}): RegisteredApp {
  return {
    packageName: 'com.example.chat',
    appName: 'Example Chat',
    category: 'messaging',
    actions: ['send_message', 'share', 'call', 'open_url', 'launch'],
    grantedActions: ['send_message', 'share', 'call', 'open_url', 'launch'],
    aliases: [],
    iconUri: null,
    systemApp: false,
    enabled: true,
    available: true,
    lastSeenAt: 1,
    ...overrides,
  };
}

type FakeBridge = AppConnectorBridge & { sent: IntentSpec[] };

function fakeBridge(
  resolve: (spec: IntentSpec) => IntentEnvelope | null = () => null
): FakeBridge {
  const sent: IntentSpec[] = [];

  return {
    sent,
    async resolveIntent(spec) {
      return (
        resolve(spec) ?? {
          ok: true,
          resolution: {
            packageName: spec.packageName ?? 'com.example.chat',
            activityName: '.Main',
            label: 'Example Chat',
          },
        }
      );
    },
    async sendIntent(spec) {
      sent.push(spec);
      return {
        ok: true,
        resolution: {
          packageName: spec.packageName ?? 'com.example.chat',
          activityName: '.Main',
          label: 'Example Chat',
        },
      };
    },
  };
}

function ports(overrides: Partial<AppConnectorPorts> = {}): AppConnectorPorts {
  return {
    bridge: fakeBridge(),
    templates: [],
    accessibilityFallbackEnabled: false,
    accessibilityServiceAvailable: false,
    ...overrides,
  };
}

const TEMPLATE: DeepLinkTemplate = {
  id: 'link-1',
  packageName: 'com.example.chat',
  action: 'send_message',
  template: 'examplechat://send?text={body}',
  enabled: true,
};

beforeEach(() => {
  clearAppAdapters();
});

describe('resolveAppAction', () => {
  it('resolves a standard intent and describes the remaining user steps', async () => {
    const result = await resolveAppAction(
      ports(),
      { action: 'send_message', recipient: '+15550102000', body: 'Hello' },
      app()
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.requiresConfirmation).toBe(true);
    expect(result.plan.external).toBe(true);
    expect(result.plan.candidate.spec.packageName).toBe('com.example.chat');
    expect(result.plan.prefill.body).toBe('Hello');
    expect(result.plan.userSteps.join(' ')).toContain('tap Send');
  });

  it('prefers a structured adapter over intents', async () => {
    registerAppAdapter({
      packageName: 'com.example.chat',
      label: 'Example API',
      supports: (action) => action === 'send_message',
      build: () => ({
        id: 'adapter-call',
        label: 'Send through the Example API',
        spec: { action: 'example.api.SEND', packageName: 'com.example.chat' },
        userSteps: [],
        canSetRecipient: true,
      }),
    });

    const result = await resolveAppAction(
      ports(),
      { action: 'send_message', body: 'Hello' },
      app()
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.candidate.id).toBe('adapter-call');
    expect(result.plan.candidate.label).toBe('Example API');
  });

  it('falls back to a stored deep link when no intent resolves', async () => {
    const bridge = fakeBridge((spec) =>
      spec.dataUri?.startsWith('examplechat://')
        ? null
        : { ok: false, code: 'no_receiver', message: 'No receiver.' }
    );

    const result = await resolveAppAction(
      ports({ bridge, templates: [TEMPLATE] }),
      { action: 'send_message', body: 'Hello there' },
      app()
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.plan.candidate.id).toBe('deep-link');
    expect(result.plan.candidate.spec.dataUri).toBe('examplechat://send?text=Hello%20there');
  });

  it('refuses a sensitive action that the person has not granted', async () => {
    let called = false;
    const bridge = fakeBridge(() => {
      called = true;
      return null;
    });

    const result = await resolveAppAction(
      ports({ bridge }),
      { action: 'send_message', body: 'Hello' },
      app({ grantedActions: ['launch'] })
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('action_not_granted');
    expect(called).toBe(false);
  });

  it('refuses a disconnected or uninstalled app', async () => {
    const disconnected = await resolveAppAction(
      ports(),
      { action: 'launch' },
      app({ enabled: false })
    );
    expect(disconnected.ok).toBe(false);
    if (!disconnected.ok) expect(disconnected.code).toBe('app_not_connected');

    const missing = await resolveAppAction(
      ports(),
      { action: 'launch' },
      app({ available: false })
    );
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe('app_unavailable');
  });

  it('reports no receiver when every strategy fails', async () => {
    const bridge = fakeBridge(() => ({
      ok: false,
      code: 'no_receiver',
      message: 'The app does not accept this action.',
    }));

    const result = await resolveAppAction(
      ports({ bridge }),
      { action: 'send_message', body: 'Hello' },
      app()
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('no_receiver');
      expect(result.message).toContain('does not accept');
    }
  });

  it('offers only an explicit accessibility hand-off, never silent automation', async () => {
    const bridge = fakeBridge((spec) =>
      spec.action === 'android.intent.action.MAIN'
        ? null
        : { ok: false, code: 'no_receiver', message: 'No receiver.' }
    );

    const blocked = await resolveAppAction(
      ports({ bridge }),
      { action: 'send_message', body: 'Hello' },
      app()
    );
    expect(blocked.ok).toBe(false);

    const disabled = await resolveAppAction(
      ports({ bridge, accessibilityFallbackEnabled: true }),
      { action: 'send_message', body: 'Hello' },
      app()
    );
    expect(disabled.ok).toBe(false);
    if (!disabled.ok) expect(disabled.code).toBe('accessibility_disabled');

    const handoff = await resolveAppAction(
      ports({
        bridge,
        accessibilityFallbackEnabled: true,
        accessibilityServiceAvailable: true,
      }),
      { action: 'send_message', body: 'Hello' },
      app()
    );
    expect(handoff.ok).toBe(true);
    if (!handoff.ok) return;
    expect(handoff.plan.candidate.id).toBe('accessibility-handoff');
    expect(handoff.plan.requiresConfirmation).toBe(true);
    expect(handoff.plan.userSteps.join(' ')).toContain('does not type or send for you');
  });
});

describe('routeAppAction', () => {
  it('resolves a natural-language app name', async () => {
    const result = await routeAppAction(
      ports(),
      [app({
        packageName: 'com.google.android.gm',
        appName: 'Gmail',
        aliases: ['mail'],
        actions: ['compose_email', 'launch'],
        grantedActions: ['compose_email', 'launch'],
      })],
      { action: 'compose_email', targetAppQuery: 'mail' }
    );

    expect(result.ok).toBe(true);
  });

  it('asks for a choice when two apps are equally plausible', async () => {
    const result = await routeAppAction(
      ports(),
      [
        app({ packageName: 'com.whatsapp', appName: 'WhatsApp' }),
        app({ packageName: 'com.whatsapp.w4b', appName: 'WhatsApp Business' }),
      ],
      { action: 'send_message', body: 'Hello', targetAppQuery: 'whatsapp' }
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('app_ambiguous');
      expect(result.candidates?.length).toBeGreaterThan(1);
    }
  });

  it('explains when no connected app matches', async () => {
    const result = await routeAppAction(ports(), [app()], {
      action: 'launch',
      targetAppQuery: 'Signal',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('app_not_connected');
      expect(result.message).toContain('Connect your apps');
    }
  });
});

describe('confirmation gate', () => {
  it('never fires an intent without confirmation for a sensitive action', async () => {
    const bridge = fakeBridge();
    const routed = await resolveAppAction(
      ports({ bridge }),
      { action: 'send_message', recipient: '+15550102000', body: 'Hello' },
      app()
    );
    expect(routed.ok).toBe(true);
    if (!routed.ok) return;

    const refused = await executeRoutedAction(ports({ bridge }), routed.plan, {
      confirmed: false,
    });
    expect(refused).toMatchObject({ ok: false, code: 'confirmation_required' });
    expect(bridge.sent).toHaveLength(0);

    const allowed = await executeRoutedAction(ports({ bridge }), routed.plan, {
      confirmed: true,
    });
    expect(allowed.ok).toBe(true);
    expect(bridge.sent).toHaveLength(1);
  });

  it('lets a non-sensitive launch run without a confirmation flag', async () => {
    const bridge = fakeBridge();
    const routed = await resolveAppAction(ports({ bridge }), { action: 'launch' }, app());
    expect(routed.ok).toBe(true);
    if (!routed.ok) return;

    const result = await executeRoutedAction(ports({ bridge }), routed.plan, {
      confirmed: false,
    });
    expect(result.ok).toBe(true);
    expect(bridge.sent).toHaveLength(1);
  });
});
