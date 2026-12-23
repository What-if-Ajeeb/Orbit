import type { AgentActionIntegration } from '@/engine/agent-actions/types';
import {
  isAppActionKind,
  type AppActionKind,
  type IntentSpec,
} from '@/engine/app-connector/types';
import { validateActionInput } from '@/engine/app-connector/intent';

export type AppActionPayload = {
  actionId: string;
  packageName: string;
  appName: string;
  action: AppActionKind;
  recipient?: string;
  subject?: string;
  body?: string;
  url?: string;
  intentSpec: IntentSpec;
  resolution?: { packageName: string; activityName: string; label: string };
  userSteps?: string[];
  requiresConfirmation?: boolean;
};

const ACTION_LABELS: Record<AppActionKind, { verb: string; label: string }> = {
  send_message: { verb: 'Send a message', label: 'Send message' },
  compose_email: { verb: 'Write an email', label: 'Compose email' },
  call: { verb: 'Start a call', label: 'Open dialer' },
  open_url: { verb: 'Open a link', label: 'Open link' },
  create_note: { verb: 'Create a note', label: 'Create note' },
  share: { verb: 'Share text', label: 'Share' },
  launch: { verb: 'Open', label: 'Open app' },
};

function text(value: unknown, max = 4_000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function clipped(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

function validIntentSpec(value: unknown, packageName: string): IntentSpec | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const spec = value as Partial<IntentSpec>;

  if (
    typeof spec.action !== 'string' ||
    !spec.action.trim() ||
    spec.packageName !== packageName
  ) {
    return null;
  }

  return spec as IntentSpec;
}

/**
 * Turns the app router's plan into the same approval card the rest of ORBIT
 * uses. Approval is always required; execution goes through
 * `app_action_execute` with the exact intent spec bound to the card.
 */
export const APP_ACTION_INTEGRATION: AgentActionIntegration<AppActionPayload> = {
  kind: 'app',
  label: 'App action',
  toolName: 'app_action_execute',
  requiredPermissions: ['app.action.execute'],
  approval: 'always',
  validate: (payload) => {
    if (!text(payload.actionId, 160)) {
      return 'The approval card id is missing.';
    }
    if (!text(payload.packageName, 255)) {
      return 'Choose an app first.';
    }
    if (!isAppActionKind(payload.action)) {
      return 'Choose a supported action.';
    }
    if (!validIntentSpec(payload.intentSpec, payload.packageName)) {
      return 'The exact intent is missing or does not match the app.';
    }

    return validateActionInput({
      action: payload.action,
      recipient: payload.recipient,
      subject: payload.subject,
      body: payload.body,
      url: payload.url,
    });
  },
  describe: (payload) => {
    const meta = ACTION_LABELS[payload.action];
    const recipient = text(payload.recipient, 320);
    const subject = text(payload.subject, 300);
    const body = text(payload.body, 8_000);
    const url = text(payload.url, 4_096);
    const lines: string[] = [
      `App: ${payload.appName} (${payload.packageName})`,
      `Action: ${meta.label}`,
    ];

    if (recipient) {
      lines.push(`To: ${recipient}`);
    } else if (payload.action === 'send_message' || payload.action === 'compose_email') {
      lines.push('To: choose in the app');
    }

    if (subject) lines.push(`Subject: ${clipped(subject, 200)}`);
    if (body) lines.push(`Text: ${clipped(body, 800)}`);
    if (url) lines.push(`Link: ${clipped(url, 300)}`);
    if (payload.resolution?.label) lines.push(`Opens: ${payload.resolution.label}`);

    for (const step of payload.userSteps ?? []) {
      lines.push(`Then: ${step}`);
    }

    if (payload.action !== 'launch') {
      lines.push(`You finish this in ${payload.appName}. ORBIT cannot send it for you.`);
    }

    return {
      title: `${meta.verb} with ${payload.appName}`,
      target: recipient || payload.appName,
      lines,
    };
  },
  buildArgs: (payload) => ({
    actionId: text(payload.actionId, 160),
    packageName: text(payload.packageName, 255),
    appName: text(payload.appName, 120),
    action: payload.action,
    ...(text(payload.recipient, 320) ? { recipient: text(payload.recipient, 320) } : {}),
    ...(text(payload.body, 8_000) ? { body: text(payload.body, 8_000) } : {}),
    intentSpec: payload.intentSpec,
    requiresConfirmation: payload.requiresConfirmation !== false,
  }),
};
