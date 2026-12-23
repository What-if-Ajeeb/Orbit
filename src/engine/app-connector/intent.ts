import { SENSITIVE_APP_ACTIONS, type AppActionInput, type AppActionKind, type IntentCandidate, type IntentSpec, type RegisteredApp } from './types';

export const ANDROID_ACTIONS = {
  main: 'android.intent.action.MAIN',
  view: 'android.intent.action.VIEW',
  send: 'android.intent.action.SEND',
  sendTo: 'android.intent.action.SENDTO',
  dial: 'android.intent.action.DIAL',
  insert: 'android.intent.action.INSERT',
  createNote: 'android.intent.action.CREATE_NOTE',
} as const;

export const ANDROID_EXTRAS = {
  text: 'android.intent.extra.TEXT',
  subject: 'android.intent.extra.SUBJECT',
  email: 'android.intent.extra.EMAIL',
  smsBody: 'sms_body',
  title: 'android.intent.extra.TITLE',
} as const;

export const ANDROID_CATEGORIES = {
  launcher: 'android.intent.category.LAUNCHER',
  default: 'android.intent.category.DEFAULT',
} as const;

const MAX_BODY = 8_000;
const MAX_SUBJECT = 300;
const MAX_RECIPIENT = 320;

export function requiresConfirmationFor(action: AppActionKind): boolean {
  return SENSITIVE_APP_ACTIONS.has(action);
}

/** Keeps a dialable number: optional leading +, digits only afterwards. */
export function normalizePhone(value: string): string {
  const trimmed = value.trim();
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  return `${plus ? '+' : ''}${digits}`.slice(0, MAX_RECIPIENT);
}

export function isPhoneLike(value: string): boolean {
  const normalized = normalizePhone(value);
  const digits = normalized.replace(/\D/g, '');
  return digits.length >= 3 && digits.length <= 20;
}

export function isEmailLike(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(value.trim());
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function mailto(input: AppActionInput): string {
  const recipient = text(input.recipient, MAX_RECIPIENT);
  const query: string[] = [];
  const subject = text(input.subject, MAX_SUBJECT);
  const body = text(input.body, MAX_BODY);

  if (subject) query.push(`subject=${encodeURIComponent(subject)}`);
  if (body) query.push(`body=${encodeURIComponent(body)}`);

  return `mailto:${recipient}${query.length ? `?${query.join('&')}` : ''}`;
}

/**
 * Turns one typed action into ordered Android intent candidates for one app.
 * The router tries them in order and stops at the first that resolves.
 * This function is pure: it never checks the allowlist or fires anything.
 */
export function buildIntentCandidates(
  input: AppActionInput,
  app: Pick<RegisteredApp, 'packageName' | 'appName'>
): IntentCandidate[] {
  const packageName = app.packageName;
  const body = text(input.body, MAX_BODY);
  const subject = text(input.subject, MAX_SUBJECT);
  const recipient = text(input.recipient, MAX_RECIPIENT);
  const url = text(input.url, 4_096);
  const extras = input.extras ?? {};

  switch (input.action) {
    case 'send_message': {
      const candidates: IntentCandidate[] = [];
      const phone = isPhoneLike(recipient) ? normalizePhone(recipient) : '';

      if (phone) {
        candidates.push({
          id: 'sms-intent',
          label: 'Open the message composer',
          spec: {
            action: ANDROID_ACTIONS.sendTo,
            packageName,
            dataUri: `smsto:${phone}`,
            extras: { ...extras, [ANDROID_EXTRAS.smsBody]: body },
          },
          userSteps: ['Review the message and tap Send.'],
          canSetRecipient: true,
        });
      }

      candidates.push({
        id: 'send-text',
        label: 'Share the message text',
        spec: {
          action: ANDROID_ACTIONS.send,
          packageName,
          mimeType: 'text/plain',
          extras: { ...extras, [ANDROID_EXTRAS.text]: body },
        },
        userSteps: [
          'Choose the recipient in the app.',
          'Review the message and tap Send.',
        ],
        canSetRecipient: false,
      });

      return candidates;
    }

    case 'compose_email': {
      return [
        {
          id: 'mailto-intent',
          label: 'Open a new email',
          spec: {
            action: ANDROID_ACTIONS.sendTo,
            packageName,
            dataUri: mailto(input),
            extras: {
              ...extras,
              ...(subject ? { [ANDROID_EXTRAS.subject]: subject } : {}),
              ...(body ? { [ANDROID_EXTRAS.text]: body } : {}),
            },
          },
          userSteps: ['Review the email and tap Send.'],
          canSetRecipient: Boolean(recipient),
        },
        {
          id: 'send-email',
          label: 'Share as an email',
          spec: {
            action: ANDROID_ACTIONS.send,
            packageName,
            mimeType: 'message/rfc822',
            extras: {
              ...extras,
              ...(recipient ? { [ANDROID_EXTRAS.email]: [recipient] } : {}),
              ...(subject ? { [ANDROID_EXTRAS.subject]: subject } : {}),
              ...(body ? { [ANDROID_EXTRAS.text]: body } : {}),
            },
          },
          userSteps: ['Choose the recipient in the app.', 'Review the email and tap Send.'],
          canSetRecipient: Boolean(recipient),
        },
      ];
    }

    case 'call': {
      const phone = normalizePhone(recipient);

      return [
        {
          id: 'dial-intent',
          label: 'Open the dialer',
          spec: {
            action: ANDROID_ACTIONS.dial,
            packageName,
            dataUri: `tel:${phone}`,
            extras,
          },
          userSteps: ['Check the number and tap Call.'],
          canSetRecipient: true,
        },
      ];
    }

    case 'open_url': {
      return [
        {
          id: 'view-intent',
          label: 'Open the link',
          spec: {
            action: ANDROID_ACTIONS.view,
            packageName,
            dataUri: url,
            categories: [ANDROID_CATEGORIES.default],
            extras,
          },
          userSteps: [],
          canSetRecipient: false,
        },
      ];
    }

    case 'create_note': {
      return [
        {
          id: 'create-note-intent',
          label: 'Create a note',
          spec: {
            action: ANDROID_ACTIONS.createNote,
            packageName,
            mimeType: 'text/plain',
            extras: {
              ...extras,
              ...(subject ? { [ANDROID_EXTRAS.subject]: subject } : {}),
              [ANDROID_EXTRAS.text]: body,
            },
          },
          userSteps: ['Review the note and save it.'],
          canSetRecipient: false,
        },
        {
          id: 'send-note',
          label: 'Share as a note',
          spec: {
            action: ANDROID_ACTIONS.send,
            packageName,
            mimeType: 'text/plain',
            extras: {
              ...extras,
              ...(subject ? { [ANDROID_EXTRAS.subject]: subject } : {}),
              [ANDROID_EXTRAS.text]: body,
            },
          },
          userSteps: ['Review the note and save it.'],
          canSetRecipient: false,
        },
      ];
    }

    case 'share': {
      return [
        {
          id: 'share-text',
          label: 'Share the text',
          spec: {
            action: ANDROID_ACTIONS.send,
            packageName,
            mimeType: 'text/plain',
            extras: {
              ...extras,
              ...(subject ? { [ANDROID_EXTRAS.subject]: subject } : {}),
              [ANDROID_EXTRAS.text]: body || url,
            },
          },
          userSteps: ['Choose where to share it in the app.'],
          canSetRecipient: false,
        },
      ];
    }

    case 'launch':
    default: {
      return [
        {
          id: 'launch-intent',
          label: 'Open the app',
          spec: {
            action: ANDROID_ACTIONS.main,
            packageName,
            categories: [ANDROID_CATEGORIES.launcher],
            extras,
          },
          userSteps: [],
          canSetRecipient: false,
        },
      ];
    }
  }
}

/** A short, person-facing validation message, or null when the action is complete. */
export function validateActionInput(input: AppActionInput): string | null {
  if (!input.action) {
    return 'Choose an action.';
  }

  const body = typeof input.body === 'string' ? input.body.trim() : '';
  const recipient = typeof input.recipient === 'string' ? input.recipient.trim() : '';
  const url = typeof input.url === 'string' ? input.url.trim() : '';

  if (input.action === 'send_message' && !body) {
    return 'Write the message first.';
  }

  if (input.action === 'call' && !isPhoneLike(recipient)) {
    return 'Enter a phone number to dial.';
  }

  if (input.action === 'open_url' && !isHttpUrl(url)) {
    return 'Enter a valid http or https link.';
  }

  if ((input.action === 'share' || input.action === 'create_note') && !body && !url) {
    return 'Write the text to share first.';
  }

  if (body.length > MAX_BODY) {
    return 'The message is too long.';
  }

  return null;
}

export function intentSpecJson(spec: IntentSpec): string {
  return JSON.stringify(spec);
}
