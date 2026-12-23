import { adapterCandidate } from './adapters';
import { deepLinkCandidate } from './deep-links';
import { buildIntentCandidates, requiresConfirmationFor, validateActionInput } from './intent';
import { matchApps } from './matching';
import type {
  AppActionInput,
  AppMatch,
  AppRouteFailure,
  AppRouteResult,
  DeepLinkTemplate,
  IntentResolution,
  RegisteredApp,
  RoutePlan,
} from './types';

export type IntentEnvelope =
  | { ok: true; resolution: IntentResolution }
  | { ok: false; code: string; message: string };

/** The narrow native surface the router needs; faked in unit tests. */
export type AppConnectorBridge = {
  resolveIntent: (spec: RoutePlan['candidate']['spec']) => Promise<IntentEnvelope>;
  sendIntent: (spec: RoutePlan['candidate']['spec']) => Promise<IntentEnvelope>;
};

export type AppConnectorPorts = {
  bridge: AppConnectorBridge;
  templates: readonly DeepLinkTemplate[];
  /** User setting, off by default. It can never be assumed. */
  accessibilityFallbackEnabled: boolean;
  /** Whether Android currently has ORBIT's accessibility service enabled. */
  accessibilityServiceAvailable: boolean;
};

function failure(
  code: AppRouteFailure['code'],
  message: string,
  candidates?: AppMatch[]
): AppRouteFailure {
  return { ok: false, code, message, ...(candidates ? { candidates } : {}) };
}

/**
 * Resolves one action against one app in the documented order:
 * adapter, standard intents, stored deep links, then an explicit
 * accessibility hand-off. It never fires an intent; it only resolves.
 */
export async function resolveAppAction(
  ports: AppConnectorPorts,
  input: AppActionInput,
  app: RegisteredApp
): Promise<AppRouteResult> {
  const validation = validateActionInput(input);
  if (validation) {
    return failure('invalid_request', validation);
  }

  if (!app.enabled) {
    return failure('app_not_connected', `Connect ${app.appName} first.`);
  }

  if (!app.available) {
    return failure(
      'app_unavailable',
      `${app.appName} is not installed on this phone any more.`
    );
  }

  if (!app.actions.includes(input.action)) {
    return failure(
      'action_not_supported',
      `${app.appName} does not accept this action on this phone.`
    );
  }

  if (
    requiresConfirmationFor(input.action) &&
    !app.grantedActions.includes(input.action)
  ) {
    return failure(
      'action_not_granted',
      `You have not allowed ${app.appName} to ${actionPhrase(input.action)} yet.`
    );
  }

  const requiresConfirmation = input.requiresConfirmation ?? requiresConfirmationFor(input.action);
  let lastFailure: AppRouteFailure | null = null;

  const attempt = async (
    candidate: RoutePlan['candidate'],
    adapterLabel?: string
  ): Promise<AppRouteResult | null> => {
    const resolved = await ports.bridge.resolveIntent(candidate.spec);

    if (!resolved.ok) {
      lastFailure = failure(
        resolved.code === 'app_unavailable' ? 'app_unavailable' : 'no_receiver',
        resolved.message
      );
      return null;
    }

    return {
      ok: true,
      plan: {
        app: {
          packageName: app.packageName,
          appName: app.appName,
          iconUri: app.iconUri,
        },
        action: input.action,
        requiresConfirmation,
        external: input.action !== 'launch',
        candidate: adapterLabel ? { ...candidate, label: adapterLabel } : candidate,
        resolution: resolved.resolution,
        prefill: {
          ...(input.recipient ? { recipient: input.recipient } : {}),
          ...(input.subject ? { subject: input.subject } : {}),
          ...(input.body ? { body: input.body } : {}),
          ...(input.url ? { url: input.url } : {}),
        },
        userSteps: candidate.userSteps,
      },
    };
  };

  // a) A structured adapter (MCP plugin, connection tool) owns this app.
  const adapted = adapterCandidate(app.packageName, input);
  if (adapted) {
    const result = await attempt(adapted.candidate, adapted.adapter.label);
    if (result) return result;
  }

  // b) Standard Android intents.
  for (const candidate of buildIntentCandidates(input, app)) {
    const result = await attempt(candidate);
    if (result) return result;
  }

  // c) App-specific URI templates stored in SQLite (data, never code).
  for (const template of ports.templates) {
    if (template.packageName !== app.packageName) continue;

    const candidate = deepLinkCandidate(template, input, app);
    if (!candidate) continue;

    const result = await attempt(candidate);
    if (result) return result;
  }

  // d) Accessibility hand-off. It is never silent and never automates by
  //    itself: the user must have enabled it, and ORBIT only opens the app.
  if (ports.accessibilityFallbackEnabled) {
    if (!ports.accessibilityServiceAvailable) {
      return failure(
        'accessibility_disabled',
        'Accessibility is not enabled for ORBIT in Android settings. ORBIT will not act without it.'
      );
    }

    const launch = buildIntentCandidates({ action: 'launch' }, app)[0];
    const result = await attempt({
      ...launch,
      id: 'accessibility-handoff',
      label: 'Open the app so you can finish',
      userSteps: [
        'ORBIT opens the app; it does not type or send for you.',
        'Enter the recipient and paste the message yourself.',
        'Review it and tap Send.',
      ],
    });

    if (result) return result;
  }

  return (
    lastFailure ??
    failure(
      'no_receiver',
      `${app.appName} cannot open this action on this phone. Try another app.`
    )
  );
}

/** Resolves a natural-language app query, then one action against the winner. */
export async function routeAppAction(
  ports: AppConnectorPorts,
  apps: readonly RegisteredApp[],
  input: AppActionInput
): Promise<AppRouteResult> {
  const enabled = apps.filter((app) => app.enabled && app.available);
  const exact = input.packageName
    ? enabled.find((app) => app.packageName === input.packageName)
    : undefined;

  if (exact) {
    return resolveAppAction(ports, input, exact);
  }

  const query = input.targetAppQuery ?? input.packageName ?? '';
  const matches = matchApps(query, enabled);

  if (!matches.best) {
    return failure(
      'app_not_connected',
      query
        ? `No connected app matches “${query}”. Open Connect your apps to add it.`
        : 'Choose which app should handle this.'
    );
  }

  if (matches.needsDisambiguation) {
    return failure(
      'app_ambiguous',
      `“${query}” matches more than one app. Pick one.`,
      matches.candidates
    );
  }

  return resolveAppAction(ports, input, matches.best.app);
}

export type ExecuteResult =
  | { ok: true; resolution: IntentResolution }
  | { ok: false; code: AppRouteFailure['code']; message: string };

/**
 * The confirmation gate. A sensitive plan can only reach the native bridge
 * with `confirmed: true`, which only the approved chat card can produce.
 */
export async function executeRoutedAction(
  ports: AppConnectorPorts,
  plan: RoutePlan,
  options: { confirmed: boolean }
): Promise<ExecuteResult> {
  if (plan.requiresConfirmation && !options.confirmed) {
    return {
      ok: false,
      code: 'confirmation_required',
      message: 'Nothing was sent. Confirm the exact app, recipient and text first.',
    };
  }

  const result = await ports.bridge.sendIntent(plan.candidate.spec);

  return result.ok
    ? { ok: true, resolution: result.resolution }
    : { ok: false, code: result.code as AppRouteFailure['code'], message: result.message };
}

export function actionPhrase(action: AppActionInput['action']): string {
  switch (action) {
    case 'send_message':
      return 'send a message';
    case 'compose_email':
      return 'write an email';
    case 'call':
      return 'place a call';
    case 'open_url':
      return 'open a link';
    case 'create_note':
      return 'create a note';
    case 'share':
      return 'share text';
    case 'launch':
    default:
      return 'open';
  }
}
