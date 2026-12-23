/**
 * Installed-app connector contracts.
 *
 * The Kotlin bridge only discovers apps and fires bounded Android intents.
 * Everything that decides *whether* something may run lives here: the
 * allowlist, capability grants, routing order and confirmation gate.
 */

export const APP_ACTIONS = [
  'send_message',
  'compose_email',
  'call',
  'open_url',
  'create_note',
  'share',
  'launch',
] as const;

export type AppActionKind = (typeof APP_ACTIONS)[number];

/**
 * Actions that hand content to another app or start a communication. They are
 * denied until the person grants that action for that app.
 */
export const SENSITIVE_APP_ACTIONS: ReadonlySet<AppActionKind> = new Set([
  'send_message',
  'compose_email',
  'call',
  'create_note',
  'share',
]);

export function isAppActionKind(value: unknown): value is AppActionKind {
  return typeof value === 'string' && (APP_ACTIONS as readonly string[]).includes(value);
}

/** The typed action the agent asks for. Nothing here fires an intent by itself. */
export type AppActionInput = {
  /** Natural-language app name, nickname or package fragment. */
  targetAppQuery?: string;
  /** Exact package, when the agent resolved it already. */
  packageName?: string;
  action: AppActionKind;
  recipient?: string;
  subject?: string;
  body?: string;
  url?: string;
  extras?: Record<string, string | number | boolean>;
  requiresConfirmation?: boolean;
};

/** The agent-facing name for the typed action contract. */
export type ActionSchema = AppActionInput;

export type InstalledApp = {
  packageName: string;
  appName: string;
  category: string;
  actions: AppActionKind[];
  iconUri: string | null;
  systemApp: boolean;
};

export type RegisteredApp = InstalledApp & {
  enabled: boolean;
  grantedActions: AppActionKind[];
  aliases: string[];
  available: boolean;
  lastSeenAt: number;
};

export type IntentExtraValue = string | number | boolean | string[];

/** The exact bounded intent the native bridge is allowed to build. */
export type IntentSpec = {
  action: string;
  packageName?: string;
  dataUri?: string;
  mimeType?: string;
  categories?: string[];
  extras?: Record<string, IntentExtraValue>;
};

export type IntentCandidate = {
  /** Stable strategy id, e.g. `sms-intent` or `deep-link`. */
  id: string;
  /** What the person will see in the app. */
  label: string;
  spec: IntentSpec;
  /** Things the person still has to do inside the target app. */
  userSteps: string[];
  /** False when Android's intent cannot address a recipient for this app. */
  canSetRecipient: boolean;
};

export type IntentResolution = {
  packageName: string;
  activityName: string;
  label: string;
  opened?: boolean;
};

export type RoutePlan = {
  app: {
    packageName: string;
    appName: string;
    iconUri: string | null;
  };
  action: AppActionKind;
  /** Sensitive hand-offs are never sent without an explicit confirmation. */
  requiresConfirmation: boolean;
  /** True when content leaves ORBIT into another app. */
  external: boolean;
  candidate: IntentCandidate;
  resolution: IntentResolution;
  prefill: {
    recipient?: string;
    subject?: string;
    body?: string;
    url?: string;
  };
  userSteps: string[];
};

export type AppRouteErrorCode =
  | 'app_not_connected'
  | 'app_ambiguous'
  | 'app_unavailable'
  | 'action_not_supported'
  | 'action_not_granted'
  | 'no_receiver'
  | 'accessibility_disabled'
  | 'accessibility_requires_manual_step'
  | 'confirmation_required'
  | 'native_unavailable'
  | 'invalid_request'
  | 'launch_failed'
  | 'blocked_by_android';

export type AppRouteFailure = {
  ok: false;
  code: AppRouteErrorCode;
  message: string;
  /** Disambiguation candidates, when the query matched more than one app. */
  candidates?: AppMatch[];
};

export type AppRouteResult = { ok: true; plan: RoutePlan } | AppRouteFailure;

export type AppMatch = {
  app: RegisteredApp;
  score: number;
  matchedOn: 'name' | 'alias' | 'package';
};

export type AppMatchResult = {
  best: AppMatch | null;
  candidates: AppMatch[];
  needsDisambiguation: boolean;
};

export type AppAuditStatus =
  | 'proposed'
  | 'approved'
  | 'executed'
  | 'failed'
  | 'denied'
  | 'dry_run'
  | 'blocked';

export type AppAuditEntry = {
  id: string;
  userId: number;
  conversationId: number | null;
  agentId: string | null;
  actionId: string | null;
  packageName: string | null;
  appName: string | null;
  action: AppActionKind;
  recipient: string | null;
  status: AppAuditStatus;
  detail: string;
  intentJson: string;
  createdAt: number;
};

export type DeepLinkTemplate = {
  id: string;
  packageName: string;
  action: AppActionKind;
  template: string;
  enabled: boolean;
};

/**
 * A structured adapter for an app that exposes a real API (an MCP plugin, a
 * connection tool, or a native integration). Adapters run before intents.
 */
export type AppAdapter = {
  packageName: string;
  /** Human label of the adapter, e.g. "Gmail connection". */
  label: string;
  supports: (action: AppActionKind) => boolean;
  /** Build the exact intent or tool plan this adapter wants to use. */
  build: (input: AppActionInput) => IntentCandidate | null;
};
