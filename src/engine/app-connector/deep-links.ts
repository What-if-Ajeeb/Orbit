import { ANDROID_ACTIONS, ANDROID_CATEGORIES } from './intent';
import type {
  AppActionInput,
  DeepLinkTemplate,
  IntentCandidate,
  RegisteredApp,
} from './types';

/** Fills `{name}` placeholders with URL-encoded values. */
export function renderDeepLink(
  template: string,
  values: Record<string, string | undefined>
): string | null {
  const rendered = template.replace(/\{([a-z_]+)\}/gi, (_match, key: string) => {
    const value = values[key];
    return value === undefined ? `{${key}}` : encodeURIComponent(value);
  });

  // An unresolved placeholder means the app needs information we do not have.
  if (/\{[a-z_]+\}/i.test(rendered)) {
    return null;
  }

  return rendered;
}

/**
 * Turns one stored template into a candidate. Templates are data in SQLite,
 * not app-specific code, so adding an app never needs a new branch.
 */
export function deepLinkCandidate(
  template: DeepLinkTemplate,
  input: AppActionInput,
  app: Pick<RegisteredApp, 'packageName' | 'appName'>
): IntentCandidate | null {
  if (!template.enabled || template.action !== input.action) {
    return null;
  }

  const uri = renderDeepLink(template.template, {
    package: app.packageName,
    recipient: input.recipient,
    subject: input.subject,
    body: input.body,
    url: input.url,
  });

  if (!uri) {
    return null;
  }

  return {
    id: 'deep-link',
    label: `Open ${app.appName} with a link`,
    spec: {
      action: ANDROID_ACTIONS.view,
      packageName: app.packageName,
      dataUri: uri,
      categories: [ANDROID_CATEGORIES.default],
    },
    userSteps: ['Review what the app filled in and finish there.'],
    canSetRecipient: Boolean(input.recipient),
  };
}
