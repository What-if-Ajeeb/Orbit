import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

import { CATEGORY_META } from '@/engine/permissions/catalog';
import { assessCommand } from '@/engine/permissions/command-policy';
import { redactSecrets, summarizeArguments, truncate } from '@/engine/permissions/redact';
import type {
  AgentIdentity,
  ClassifiedPermissionAction,
  PairedDeviceRecord,
  PermissionCategory,
  PermissionTarget,
  RiskLevel,
} from '@/engine/permissions/types';

export type ClassifyInput = {
  toolName: string;
  args: Record<string, unknown>;
  agent: AgentIdentity;
  projectId: string;
  projectLabel: string;
  devices?: PairedDeviceRecord[];
  /** Stable version of the active policy rules, when supplied by the caller. */
  policyVersion?: string;
  /** Stable connected-account identity, so approvals never carry across accounts. */
  accountKey?: string | null;
};

const SAFE_CALENDAR_TOOLS = new Set([
  'calendar_search',
  'calendar_create',
  'calendar_update',
]);

const SAFE_TASK_TOOLS = new Set([
  'list_tasks',
  'create_task',
  'update_task',
  'complete_task',
]);

const ARTIFACT_TOOLS = new Set([
  'artifact_create',
  'artifact_update',
  'artifact_edit',
  'artifact_read',
  'artifact_append',
  'artifact_list',
]);

const GOOGLE_READ_TOOLS = new Set([
  'google_gmail_search',
  'google_gmail_read',
  'google_drive_search',
  'google_drive_read',
]);

const GOOGLE_WRITE_TOOLS = new Set([
  'google_gmail_draft',
  'google_gmail_send',
  'google_drive_trash',
]);

const SLACK_READ_TOOLS = new Set(['slack_channels_list']);

/** Native mail triage over the connected Gmail account. */
const MAIL_ASSISTANT_TOOL_PATTERN = /^plugin__orbit_builtin_mail_assistant__/;

/**
 * The sandbox's reviewed file tools. `sandbox_read_file` keeps its existing
 * generic file-read classification; only the newer operations are matched here.
 */
const SANDBOX_FILE_TOOL_PATTERN =
  /sandbox_(write|list|stat|search)_files?|sandbox_file_(convert|patch)$/;

/** One mediated HTTPS fetch, classified as external network access. */
const SANDBOX_NETWORK_TOOL_PATTERN =
  /^(?:sandbox_fetch_url|plugin__orbit_builtin_web_research__)/;

/**
 * Reviewed orbit.data-toolkit transforms. They operate only on the supplied
 * arguments: no code execution, file, network or storage effect.
 */
const DATA_TOOLKIT_TOOL_PATTERN = /^plugin__orbit_builtin_data_toolkit__/;

/** Read-only local briefings over calendar, tasks and channels. */
const BRIEFINGS_TOOL_PATTERN = /^plugin__orbit_builtin_briefings__/;

/** Read-only calendar slot search. */
const SCHEDULER_PLUS_TOOL_PATTERN = /^plugin__orbit_builtin_scheduler_plus__/;

const COMMAND_TOOL_PATTERN =
  /(?:^|_)(?:command|terminal|shell|exec|execute|run)(?:$|_)/i;

const FILE_DELETE_PATTERN = /(?:delete|remove|unlink|trash|rm)(?:[_-]?(?:file|folder|path|dir))?/i;
const FILE_READ_PATTERN = /(?:read|open|list|stat|inspect)(?:[_-]?(?:file|folder|path|dir))?/i;
const FILE_WRITE_PATTERN = /(?:write|create|edit|patch|append|save|mkdir)(?:[_-]?(?:file|folder|path|dir))?/i;
const BROWSER_PATTERN = /(?:browser|playwright|puppeteer|selenium|automation)/i;
const WEB_PATTERN = /(?:web|url|http|fetch|search|scrape|crawl|website|request)/i;
const INSTALL_PATTERN = /(?:install|dependency|dependencies|package|apk|app_install)/i;
const CAMERA_PATTERN = /(?:camera|microphone|mic|record_audio|photo|video|audio)/i;
const LOCATION_PATTERN = /(?:location|gps|geolocation)/i;
const CONTACTS_PATTERN = /(?:contact|address_book)/i;
const DATABASE_PATTERN = /(?:database|sqlite|sql|query|record|table)/i;
const NETWORK_PATTERN = /(?:network|socket|ping|dns|bandwidth)/i;
const BACKGROUND_PATTERN = /(?:background|cron|schedule|automation|job|queue)/i;

const RISK_ORDER: Record<RiskLevel, number> = { low: 0, medium: 1, high: 2, critical: 3 };

type CriticalKind = 'payment' | 'external_send' | 'permanent_delete' | 'security' | 'account';

type CriticalMatch = {
  kind: CriticalKind;
  reason: string;
};

/**
 * Critical means a user-confirmation gate that no saved grant can ever skip.
 * Names are matched on whole underscore-separated segments so a Gmail *read*
 * tool is never accidentally promoted to “send email”.
 */
const CRITICAL_NAME_RULES: [CriticalKind, RegExp][] = [
  [
    'payment',
    /(?:^|_)(?:pay|payment|purchase|checkout|charge|billing|transfer|withdraw|refund|wallet|crypto|tip)(?:$|_)/i,
  ],
  [
    'external_send',
    /(?:^|_)(?:send|reply|share|post|publish|message|sms|notify)(?:$|_)|(?:send|reply)[_-](?:email|message)|(?:email|message)[_-](?:send|reply)/i,
  ],
  [
    'permanent_delete',
    /(?:permanent(?:ly)?[_-]?delete|delete[_-]?(?:forever|permanent|task|file|folder|account)|destroy|purge|wipe)(?:_|$)/i,
  ],
  [
    'security',
    /(?:^|_)(?:password|passphrase|2fa|mfa|credential|security[_-]?setting|account[_-]?security|api[_-]?key|secret[_-]?(?:rotate|reset)|permission[_-]?change)(?:$|_)/i,
  ],
  ['account', /(?:^|_)(?:create[_-]?(?:account|user)|sign[_-]?up|register[_-]?account)(?:$|_)/i],
];

const CRITICAL_ARG_KEYS = [
  'amount',
  'price',
  'payment',
  'purchase',
  'checkout',
  'transfer',
  'withdraw',
  'refund',
  'recipient',
  'card',
  'cvv',
  'wallet',
  'password',
  'api_key',
];

const CRITICAL_TARGET_KEYS = ['recipient', 'to', 'email', 'phone', 'address', 'path', 'file_path', 'file', 'url', 'id'];

/**
 * Default cooperative execution limit for a classified action. A tool may
 * declare a shorter limit; the executor clamps both to a safe maximum.
 */
export function executionTimeoutForCategory(category: PermissionCategory): number {
  if (category === 'computer_access' || category === 'terminal_commands') {
    return 60_000;
  }

  if (category === 'background_automation' || category === 'browser_automation') {
    return 45_000;
  }

  return 20_000;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function firstString(args: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = args[key];

    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }

  return '';
}

function firstNumber(args: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = args[key];

    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
      return Number(value);
    }
  }

  return null;
}

function prettyToolName(name: string): string {
  return name
    .replace(/^mcp__/, '')
    .replace(/__/g, ' · ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function maxRisk(left: RiskLevel, right: RiskLevel): RiskLevel {
  return RISK_ORDER[left] >= RISK_ORDER[right] ? left : right;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`)
      .join(',')}}`;
  }

  return JSON.stringify(value ?? null);
}

function fingerprintFor(input: ClassifyInput, scopeKey: string): string {
  const source = stableStringify({
    tool: input.toolName,
    project: input.projectId,
    scope: scopeKey,
    args: input.args,
  });
  return bytesToHex(sha256(utf8ToBytes(truncate(source, 8000))));
}

/**
 * Full-input fingerprint for v2 approvals. Unlike v1 it never truncates the
 * stable JSON, so arguments past the legacy 8000-byte cutoff still revoke a
 * saved approval. `policyVersion` is included when the caller supplies it.
 */
export function fingerprintForV2(
  input: ClassifyInput,
  scopeKey: string,
  policyVersion?: string
): string {
  const version = policyVersion ?? input.policyVersion;
  const source = stableStringify({
    tool: input.toolName,
    project: input.projectId,
    scope: scopeKey,
    args: input.args,
    ...(version ? { policyVersion: version } : {}),
  });
  return bytesToHex(sha256(utf8ToBytes(source)));
}

/** Returns the exact reason when an action needs a fresh critical confirmation. */
function criticalMatch(args: Record<string, unknown>, toolName: string): CriticalMatch | null {
  for (const [kind, pattern] of CRITICAL_NAME_RULES) {
    if (pattern.test(toolName)) {
      const reasons: Record<CriticalKind, string> = {
        payment: 'This action moves money or completes a purchase.',
        external_send: 'This action sends something to a person or service outside ORBIT.',
        permanent_delete: 'This action permanently deletes data and cannot be undone by ORBIT.',
        security: 'This action changes a password, credential, or security setting.',
        account: 'This action creates a new account or identity.',
      };
      return { kind, reason: reasons[kind] };
    }
  }

  if (args.permanent === true || args.force === true || args.irreversible === true) {
    return {
      kind: 'permanent_delete',
      reason: 'The caller explicitly requested a permanent or irreversible operation.',
    };
  }

  if (CRITICAL_ARG_KEYS.some((key) => key in args)) {
    return {
      kind: 'payment',
      reason: 'The arguments include a payment, recipient, credential, or security-sensitive value.',
    };
  }

  return null;
}

function criticalTarget(
  match: CriticalMatch,
  args: Record<string, unknown>,
  projectLabel: string
): PermissionTarget {
  const explicit = CRITICAL_TARGET_KEYS.map((key) => firstString(args, [key])).find(Boolean);

  switch (match.kind) {
    case 'payment': {
      const rawAmount = args.amount ?? args.price ?? args.total;
      const amount =
        typeof rawAmount === 'number' || typeof rawAmount === 'string' ? String(rawAmount).trim() : '';
      const currency = firstString(args, ['currency']);
      const recipient = firstString(args, ['recipient', 'to', 'payee', 'email', 'phone']);
      return {
        kind: 'service',
        label: recipient || explicit || 'Payment recipient',
        detail: amount ? `${amount}${currency ? ` ${currency}` : ''} · external payment` : 'External payment',
      };
    }
    case 'external_send':
      return {
        kind: 'service',
        label: explicit || 'External recipient',
        detail: `${projectLabel} · recipient and content shown above`,
      };
    case 'permanent_delete':
      return {
        kind: 'resource',
        label: explicit || 'Protected data',
        detail: `${projectLabel} · permanent deletion`,
      };
    case 'security':
      return {
        kind: 'resource',
        label: explicit || 'Account security setting',
        detail: `${projectLabel} · security change`,
      };
    case 'account':
      return {
        kind: 'service',
        label: explicit || 'New account',
        detail: `${projectLabel} · account creation`,
      };
  }
}

function criticalConsequences(match: CriticalMatch): string[] {
  switch (match.kind) {
    case 'payment':
      return [
        'Money or purchasing authority will be used outside ORBIT.',
        'A payment usually cannot be reversed from here.',
      ];
    case 'external_send':
      return [
        'The message or content will leave this device.',
        'The recipient may receive it even if ORBIT loses the connection.',
        'No saved permission will be reused for this action.',
      ];
    case 'permanent_delete':
      return [
        'The data will be permanently removed.',
        'ORBIT cannot restore this action; trash and undo will not be offered.',
      ];
    case 'security':
      return [
        'The security change takes effect on the real account or device.',
        'Existing sessions or credentials may stop working.',
      ];
    case 'account':
      return [
        'A new account or identity will be created outside ORBIT.',
        'The result may not be removable from inside ORBIT.',
      ];
  }
}

function hasSensitiveExternalAction(args: Record<string, unknown>, toolName: string): boolean {
  const riskyKeys = [
    'amount',
    'price',
    'payment',
    'purchase',
    'checkout',
    'transfer',
    'withdraw',
    'refund',
    'recipient',
    'to',
    'send',
    'email',
    'message',
    'card',
    'cvv',
    'wallet',
    'publish',
    'post',
  ];
  const riskyName = /(?:send|message|email|post|publish|purchase|pay|transfer|delete|remove|update|write)/i;
  const keyMatches = Object.keys(args).some((key) =>
    riskyKeys.some((risky) => key.toLowerCase().includes(risky))
  );

  return keyMatches || riskyName.test(toolName);
}

function makeAction(
  input: ClassifyInput,
  fields: {
    category: PermissionCategory;
    risk: RiskLevel;
    title: string;
    summary: string;
    actions: string[];
    target: PermissionTarget;
    reason: string;
    scopeKey: string;
    resourceKey?: string;
    narrowable?: boolean;
    reversible?: boolean;
    external?: boolean;
    cancellable?: boolean;
    freshConfirmation?: boolean;
    consequences?: string[];
    autoApprove?: boolean;
    command?: string;
    metadata?: Record<string, string | number | boolean | null>;
  }
): ClassifiedPermissionAction {
  const risk = fields.risk;
  const freshConfirmation =
    risk === 'high' || risk === 'critical' || fields.freshConfirmation === true;
  const resourceKey = fields.resourceKey ?? fields.scopeKey;
  const fingerprintV2 = fingerprintForV2(input, fields.scopeKey);
  const narrowable =
    fields.narrowable ?? (Boolean(fields.resourceKey) && !freshConfirmation);
  const external = fields.external ?? false;
  const consequences = (fields.consequences ?? []).map((entry) =>
    truncate(redactSecrets(entry), 220)
  );

  return {
    agent: input.agent,
    category: fields.category,
    risk,
    toolName: input.toolName,
    title: redactSecrets(fields.title),
    summary: redactSecrets(fields.summary),
    actions: fields.actions.map((action) => truncate(redactSecrets(action), 220)),
    target: {
      ...fields.target,
      label: redactSecrets(fields.target.label),
      detail: fields.target.detail ? redactSecrets(fields.target.detail) : undefined,
    },
    reason: redactSecrets(fields.reason),
    commandPreview: fields.command ? truncate(redactSecrets(fields.command), 600) : null,
    projectId: input.projectId,
    projectLabel: input.projectLabel,
    scopeKey: fields.scopeKey,
    resourceKey,
    fingerprint: fingerprintFor(input, fields.scopeKey),
    fingerprintV2,
    narrowable,
    freshConfirmation,
    reversible: fields.reversible ?? !freshConfirmation,
    external,
    cancellable: fields.cancellable ?? !external,
    consequences,
    // High and critical risk actions can never be "always allowed".
    allowAlways: !freshConfirmation && narrowable,
    autoApprove: fields.autoApprove === true && !freshConfirmation,
    metadata: {
      categoryLabel: CATEGORY_META[fields.category].label,
      narrowScope: narrowable,
      freshConfirmation,
      reversible: fields.reversible ?? !freshConfirmation,
      external,
      ...fields.metadata,
    },
  };
}

function taskActions(toolName: string, args: Record<string, unknown>): string[] {
  const title = firstString(args, ['title', 'name']);
  const taskId = firstNumber(args, ['task_id', 'id']);

  if (toolName === 'create_task') {
    return [
      title ? `Create task “${title}”` : 'Create a new task',
      args.due_at ? `Set a deadline` : 'Save to Orbit’s local database',
    ];
  }

  if (toolName === 'update_task') {
    return [taskId === null ? 'Update a task' : `Update task #${taskId}`];
  }

  if (toolName === 'complete_task') {
    return [taskId === null ? 'Mark a task complete' : `Mark task #${taskId} complete`];
  }

  if (toolName === 'delete_task') {
    return [taskId === null ? 'Delete a task' : `Permanently delete task #${taskId}`];
  }

  return ['Read task data from Orbit’s local database'];
}

function calendarActions(toolName: string, args: Record<string, unknown>): string[] {
  const title = firstString(args, ['title']);
  const eventId = firstString(args, ['eventId']);

  switch (toolName) {
    case 'calendar_create':
      return [
        title ? `Create event “${title}”` : 'Create a calendar event',
        args.start ? 'Save the start time in Orbit’s local calendar' : 'Save to Orbit’s local database',
      ];
    case 'calendar_update':
      return [eventId ? `Update event ${eventId}` : 'Update a calendar event'];
    case 'calendar_delete':
      return [eventId ? `Delete event ${eventId}` : 'Delete a calendar event'];
    default:
      return [title ? `Find events matching “${title}”` : 'Read the local Orbit Calendar'];
  }
}

function artifactActions(toolName: string, args: Record<string, unknown>): string[] {
  const title = firstString(args, ['title']);
  const id = firstString(args, ['id']);

  switch (toolName) {
    case 'artifact_create':
      return [title ? `Save artifact “${title}”` : 'Save a new artifact'];
    case 'artifact_update':
      return [id ? `Replace the content of ${id}` : 'Replace artifact content'];
    case 'artifact_edit':
      return [id ? `Apply small edits to ${id}` : 'Apply small edits'];
    case 'artifact_append':
      return [id ? `Append content to ${id}` : 'Append artifact content'];
    default:
      return [id ? `Read artifact ${id}` : 'Read artifact data'];
  }
}

function commandTarget(input: ClassifyInput): PermissionTarget {
  const requestedId = firstString(input.args, ['device_id', 'deviceId']);
  const device =
    input.devices?.find((entry) => entry.id === requestedId) ?? input.devices?.[0];

  if (!device) {
    return {
      kind: 'device',
      label: 'Connected computer',
      detail: 'No ORBIT Desktop Companion is paired yet.',
    };
  }

  return {
    kind: 'device',
    label: device.name,
    detail: `${device.platform} · paired companion`,
  };
}

export function classifyToolAction(input: ClassifyInput): ClassifiedPermissionAction {
  const rawName = input.toolName;
  const name = rawName.toLowerCase();
  const args = input.args;
  const command = firstString(args, ['command', 'cmd', 'script', 'shell']);
  const path = firstString(args, ['path', 'file', 'file_path', 'directory', 'dir', 'cwd']);
  const url = firstString(args, ['url', 'href', 'link', 'website']);
  const display = prettyToolName(rawName);
  const critical = criticalMatch(args, rawName);

  // Installed-app tools are handled before the generic critical/command
  // patterns: a message recipient is not a payment, and "execute" here means
  // opening an approved app hand-off, not a shell command.
  if (name === 'app_resolve') {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: 'Search connected apps',
      summary:
        'This reads the local app registry only. It cannot enable an app, grant an action or open anything.',
      actions: ['Read app names, aliases and supported actions', ...summarizeArguments(args, 2)],
      target: { kind: 'application', label: 'ORBIT app registry', detail: 'On this device' },
      reason: 'The agent is looking for the right app before preparing a hand-off.',
      scopeKey: `app-resolve:${input.projectId}`,
      metadata: { appRegistry: true, tool: rawName },
    });
  }

  if (name === 'app_action' || name === 'app_action_execute') {
    const executing = name === 'app_action_execute';
    const appName =
      firstString(args, ['appName']) || firstString(args, ['packageName']) || 'an installed app';
    const packageName = firstString(args, ['packageName']);
    const requestedAction = firstString(args, ['action']) || 'app action';
    const recipient = firstString(args, ['recipient', 'to']);

    return makeAction(input, {
      category: executing ? 'external_api' : 'background_automation',
      risk: executing ? 'high' : 'low',
      title: executing
        ? `Allow ${input.agent.name} to hand this to ${appName}?`
        : `Prepare an app hand-off for ${input.agent.name}?`,
      summary: executing
        ? 'This opens another app with the exact content shown on the approved card. You still finish the action there.'
        : 'This only writes a local approval card. Nothing is opened or sent.',
      actions: [
        executing ? `Open ${appName}` : `Prepare a card for ${appName}`,
        `Action: ${requestedAction}`,
        ...(recipient ? [`To: ${recipient}`] : []),
        ...(packageName ? [`Package: ${packageName}`] : []),
        ...summarizeArguments(args, 2),
      ],
      target: {
        kind: 'application',
        label: appName,
        detail: packageName || input.projectLabel,
      },
      reason: 'The task needs to hand work to another app on this phone.',
      scopeKey: `app:${input.projectId}:${packageName}:${requestedAction}`,
      external: executing,
      reversible: false,
      consequences: executing
        ? [
            'The other app decides what happens next.',
            'ORBIT cannot undo an action taken inside another app.',
          ]
        : undefined,
      metadata: { appAction: true, tool: rawName },
    });
  }

  if (critical) {
    const external =
      critical.kind === 'payment' ||
      critical.kind === 'external_send' ||
      critical.kind === 'account' ||
      GOOGLE_WRITE_TOOLS.has(name) ||
      name.startsWith('mcp__');
    const fingerprint = fingerprintFor(
      input,
      `critical:${rawName}:${input.projectId}`
    );

    return makeAction(input, {
      category: external ? 'external_api' : 'database_operations',
      risk: 'critical',
      title: `Confirm ${display} before it runs?`,
      summary:
        'ORBIT never saves approval for this kind of action. You will be asked again, every time, with the exact target and consequences.',
      actions: [
        `Run ${display}`,
        ...summarizeArguments(args, 5),
        ...(command ? [`Command: ${truncate(command, 160)}`] : []),
      ],
      target: criticalTarget(critical, args, input.projectLabel),
      reason: critical.reason,
      scopeKey: `critical:${rawName}:${input.projectId}`,
      resourceKey: `critical:${rawName}:${input.projectId}:${fingerprint.slice(0, 12)}`,
      narrowable: false,
      freshConfirmation: true,
      reversible: false,
      external,
      cancellable: false,
      consequences: criticalConsequences(critical),
      metadata: {
        critical: true,
        criticalKind: critical.kind,
        reason: critical.reason,
        fingerprint,
      },
    });
  }

  if (DATA_TOOLKIT_TOOL_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: `Run ${display} on supplied data`,
      summary:
        'This is a pure local transform over data you provide. It runs no code, reads no files, uses no network and writes nothing.',
      actions: [`Run ${display}`, ...summarizeArguments(args, 2)],
      target: {
        kind: 'resource',
        label: 'Supplied data',
        detail: input.projectLabel,
      },
      reason: 'The agent needs to transform, summarize or compare data locally.',
      scopeKey: `data-toolkit:${rawName}:${input.projectId}`,
      resourceKey: `data-toolkit:${rawName}:${input.projectId}`,
      narrowable: true,
      reversible: true,
      cancellable: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true, dataToolkit: true },
    });
  }

  if (SCHEDULER_PLUS_TOOL_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: `Run ${display}`,
      summary:
        'This reads your local calendar to find free time. It creates no event, sends nothing and uses no network.',
      actions: [`Run ${display}`],
      target: {
        kind: 'resource',
        label: 'Local calendar',
        detail: input.projectLabel,
      },
      reason: 'The agent needs to find an open time slot.',
      scopeKey: `scheduler-plus:${rawName}:${input.projectId}`,
      resourceKey: `scheduler-plus:${rawName}:${input.projectId}`,
      narrowable: true,
      reversible: true,
      cancellable: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true },
    });
  }

  if (BRIEFINGS_TOOL_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: `Build ${display}`,
      summary:
        'This reads your local calendar, tasks and channels to compose a brief. It changes nothing and uses no network.',
      actions: [`Run ${display}`],
      target: {
        kind: 'resource',
        label: 'Local briefing',
        detail: input.projectLabel,
      },
      reason: 'The agent needs a local summary of your day.',
      scopeKey: `briefings:${rawName}:${input.projectId}`,
      resourceKey: `briefings:${rawName}:${input.projectId}`,
      narrowable: true,
      reversible: true,
      cancellable: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true, briefing: true },
    });
  }

  if (SANDBOX_NETWORK_TOOL_PATTERN.test(name)) {
    const scope = `sandbox:network:${input.projectId}:${url || 'url'}`;

    return makeAction(input, {
      category: 'network_access',
      risk: 'medium',
      title: `Allow ${input.agent.name} to fetch a URL through the sandbox?`,
      summary:
        'This request leaves your phone. Rust allows only HTTPS to an approved host, re-authorizes every redirect and resolved address, and the approval is bound to the exact URL (and body hash for non-GET).',
      actions: [
        url ? `Fetch: ${url}` : `Run ${display}`,
        ...summarizeArguments(args, 2),
      ],
      target: {
        kind: 'website',
        label: url || 'Approved URL',
        detail: input.projectLabel,
      },
      reason:
        'The agent needs one mediated network fetch; the Android sandbox enforces the URL, allowlist, address and response-size policy.',
      scopeKey: scope,
      resourceKey: scope,
      narrowable: Boolean(url),
      external: true,
      cancellable: false,
      reversible: false,
      consequences: [
        'The request leaves this device and reaches an external service.',
        'A non-GET request can change remote state and may not be undoable.',
      ],
      metadata: {
        sandbox: true,
        operation: 'network.request',
        external: true,
      },
    });
  }

  const sandboxFileOperation = SANDBOX_FILE_TOOL_PATTERN.exec(name);

  if (sandboxFileOperation) {
    const operation = sandboxFileOperation[1] ?? 'write';
    const writing = operation === 'write';
    const scope = `sandbox:${operation}:${input.projectId}:${path || 'sandbox'}`;

    return makeAction(input, {
      category: writing ? 'file_write' : 'file_read',
      risk: writing ? 'medium' : 'low',
      title: writing
        ? `Allow ${input.agent.name} to write a sandbox file?`
        : `Allow ${input.agent.name} to inspect sandbox files?`,
      summary:
        'This stays inside ORBIT’s app-private sandbox directory. Every operation needs a fresh approval bound to the exact path, and a write is bound to the exact content hash too.',
      actions: [
        writing ? 'Write approved UTF-8 text' : `Run ${display}`,
        path ? `Target: ${path}` : 'Target: app-private sandbox',
        ...summarizeArguments(args, 2),
      ],
      target: {
        kind: 'file',
        label: path || 'App-private sandbox',
        detail: input.projectLabel,
      },
      reason:
        'The agent needs a mediated sandbox file operation; Rust and the Android layer enforce containment, symlink and size limits.',
      scopeKey: scope,
      resourceKey: scope,
      narrowable: Boolean(path),
      freshConfirmation: writing,
      metadata: { sandbox: true, operation: `file.${operation}`, localOnly: true },
    });
  }

  if (
    GOOGLE_READ_TOOLS.has(name) ||
    GOOGLE_WRITE_TOOLS.has(name) ||
    SLACK_READ_TOOLS.has(name) ||
    MAIL_ASSISTANT_TOOL_PATTERN.test(name)
  ) {
    const mailAssistant = MAIL_ASSISTANT_TOOL_PATTERN.test(name);
    const writing = GOOGLE_WRITE_TOOLS.has(name);
    const isSlack = SLACK_READ_TOOLS.has(name);
    const provider = mailAssistant
      ? 'Gmail'
      : isSlack
        ? 'Slack'
        : name.includes('gmail')
          ? 'Gmail'
          : 'Google Drive';
    const connection = isSlack ? 'slack' : 'google';
    const knownAccount = Boolean(input.accountKey?.trim());
    const accountKey = input.accountKey?.trim() || 'unidentified';
    const accountLabel = knownAccount
      ? accountKey
      : isSlack ? 'connected Slack account' : 'connected Google account';

    return makeAction(input, {
      category: 'external_api',
      risk: writing ? 'high' : 'medium',
      title: writing
        ? `Allow ${input.agent.name} to change ${provider}?`
        : `Allow ${input.agent.name} to read ${provider}?`,
      summary: writing
        ? `This changes data in your ${accountLabel}. Approve only when you trust this exact request.`
        : `Orbit will read content from your ${accountLabel}. Tokens stay in Android Keystore and are never passed to plugins.`,
      actions: [`Use ${display} on ${provider}`, ...summarizeArguments(args, 3)],
      target: {
        kind: 'service',
        label: provider,
        detail: accountLabel,
      },
      reason: 'The agent needs the connected account to complete your request.',
      scopeKey: `${connection}:${accountKey}:${rawName}:${input.projectId}`,
      // Without an account identity, no saved grant may be reused: another
      // signed-in account could otherwise inherit the approval.
      freshConfirmation: !knownAccount,
      narrowable: knownAccount,
      external: true,
      cancellable: false,
      reversible: !writing,
      consequences: writing
        ? [`The ${accountLabel} will be changed outside ORBIT.`, 'External changes are not guaranteed to be undoable.']
        : [`ORBIT will read data from your ${accountLabel}.`],
      autoApprove: false,
      metadata: { connection, tool: rawName, sensitive: true },
    });
  }

  if (name === 'orbit_plugin_discover' || name === 'orbit_plugin_request') {
    const requesting = name === 'orbit_plugin_request';

    return makeAction(input, {
      category: 'app_installation',
      risk: requesting ? 'medium' : 'low',
      title: requesting
        ? `Request a trusted plugin for ${input.agent.name}?`
        : 'Search trusted ORBIT plugins',
      summary: requesting
        ? 'The plugin install, activation and permission grant are decided in the plugin approval dialog. Denying there changes nothing.'
        : 'This only searches the bundled trusted catalog and your configured MCP servers. It cannot install, enable or grant access.',
      actions: [
        requesting ? 'Ask the user to approve the exact plugin plan' : 'Read trusted plugin metadata',
        ...summarizeArguments(args, 3),
      ],
      target: {
        kind: 'application',
        label: requesting ? 'ORBIT plugin installation' : 'ORBIT trusted plugin registry',
        detail: 'On this device',
      },
      reason:
        'The agent needs the right capability for this task and must not install anything silently.',
      scopeKey: `${name}:${input.projectId}`,
      autoApprove: true,
      metadata: {
        localOnly: true,
        pluginDemand: true,
        approvalGated: requesting,
      },
    });
  }

  if (ARTIFACT_TOOLS.has(name)) {
    const reading = name === 'artifact_read' || name === 'artifact_list';

    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: reading
        ? 'Read artifacts from your Orbit database'
        : 'Save an artifact to your Orbit database',
      summary:
        'Artifacts are self-contained files the agent saves on this device. This stays local, uses no network, and needs no extra approval.',
      actions: artifactActions(name, args),
      target: { kind: 'resource', label: 'Orbit artifacts', detail: 'On this device' },
      reason: 'The agent needs to save or read artifact content to complete your request.',
      scopeKey: `artifact:${name}:${input.projectId}`,
      resourceKey: `artifact:${name}:${input.projectId}`,
      narrowable: true,
      reversible: true,
      cancellable: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true },
    });
  }

  if (name === 'agent_action_propose') {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: 'Prepare a local approval card',
      summary:
        'This only saves a draft on this device. Nothing is sent or executed until the user confirms the exact payload on the card.',
      actions: ['Create a local approval draft (no external effect)'],
      target: { kind: 'resource', label: 'Orbit approval card', detail: 'Local draft only' },
      reason: 'The agent needs to show the exact action before anything runs.',
      scopeKey: `agent_action_propose:${input.projectId}`,
      resourceKey: `agent_action_propose:${input.projectId}`,
      reversible: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true, sideEffect: 'local_draft' },
    });
  }

  if (name === 'untrusted_content_check' || name === 'sensitive_check') {
    const untrusted = name === 'untrusted_content_check';

    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: untrusted
        ? 'Scan untrusted content for hidden instructions'
        : 'Check outgoing text for secrets and personal data',
      summary: untrusted
        ? 'This is a read-only heuristic scan. It returns pattern ids, offsets and masked excerpts, never the raw content, and it cannot execute anything.'
        : 'This is a read-only scan. Every finding is masked before it is returned, so raw secrets and personal data stay inside the tool.',
      actions: [
        untrusted ? 'Scan the supplied text for injection markers' : 'Scan the supplied text for secrets, PII and payment data',
        'Return masked findings only',
      ],
      target: { kind: 'resource', label: 'Supplied text', detail: 'On this device' },
      reason: 'The agent needs to inspect text safely before acting on it or sending it.',
      scopeKey: `${name}:${input.projectId}`,
      resourceKey: `${name}:${input.projectId}`,
      reversible: true,
      cancellable: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true },
    });
  }

  if (name === 'ask_user') {
    const question = firstString(args, ['question']);

    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: 'Ask the user a structured question',
      summary:
        'This only returns a Needs-input card. It reads and writes nothing, and the turn ends until the user answers.',
      actions: [question ? `Ask: ${truncate(question, 140)}` : 'Ask one structured question'],
      target: { kind: 'resource', label: 'User input', detail: 'This conversation' },
      reason: 'The agent is missing a decision only the user can make.',
      scopeKey: `ask_user:${input.projectId}`,
      resourceKey: `ask_user:${input.projectId}`,
      reversible: true,
      cancellable: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true },
    });
  }

  if (name === 'outbound_hold') {
    const recipient = firstString(args, ['to']);
    const action = firstString(args, ['action']) || 'stage';

    return makeAction(input, {
      category: 'database_operations',
      risk: 'medium',
      title:
        action === 'stage'
          ? 'Stage an outgoing message on this device?'
          : `Run outbound_hold (${action})`,
      summary:
        'The message is saved locally with a delay and an Undo window. This does not send anything and makes no network request.',
      actions: [
        action === 'stage' ? 'Save the message in the local hold table' : `Perform “${action}” on a held message`,
        recipient ? `Recipient: ${recipient}` : 'No recipient',
      ],
      target: {
        kind: 'resource',
        label: recipient || 'Local outbound hold',
        detail: 'On this device · nothing is sent',
      },
      reason: 'The user wants time to review or cancel an outgoing message.',
      scopeKey: `outbound_hold:${input.projectId}:${action}`,
      resourceKey: `outbound_hold:${input.projectId}:${action}`,
      narrowable: true,
      reversible: true,
      cancellable: true,
      metadata: { localOnly: true, noNetwork: true, outbound: true },
    });
  }

  if (name === 'task_wait') {
    const action = firstString(args, ['action']) || 'wait';
    const taskId = firstString(args, ['task_id']);
    const mode = firstString(args, ['event'])
      ? 'event'
      : firstString(args, ['approval_id'])
        ? 'approval'
        : 'time';

    return makeAction(input, {
      category: 'background_automation',
      risk: 'medium',
      title: action === 'wait' ? 'Pause this task until it can resume?' : `Run task_wait (${action})`,
      summary:
        'This registers a durable wait in the existing agent scheduler (or resumes/cancels one). Nothing runs while the task waits.',
      actions: [
        action === 'wait'
          ? `Wait for ${mode === 'time' ? 'a time' : mode === 'event' ? 'an event' : 'an approval'}`
          : `${action} a task wait`,
        taskId ? `Task: ${taskId}` : 'Task: newest active task in this conversation',
      ],
      target: { kind: 'resource', label: 'Orbit agent task', detail: 'On this device' },
      reason: 'The task cannot continue until a time, event or approval happens.',
      scopeKey: `task_wait:${input.projectId}:${action}`,
      resourceKey: `task_wait:${input.projectId}:${action}`,
      narrowable: true,
      reversible: true,
      cancellable: true,
      metadata: { localOnly: true, noNetwork: true, mode },
    });
  }

  if (SAFE_CALENDAR_TOOLS.has(name)) {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title:
        name === 'calendar_search'
          ? 'Read events from your local Orbit Calendar'
          : `Run ${prettyToolName(name)} in your local Orbit Calendar`,
      summary:
        'This is a low-risk calendar operation on this device. It never leaves your phone and only touches your local Orbit Calendar.',
      actions: calendarActions(name, args),
      target: { kind: 'resource', label: 'Orbit Calendar', detail: 'On this device' },
      reason: 'The agent needs to read or update local calendar data to complete your request.',
      scopeKey: `${name}:${input.projectId}`,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true },
    });
  }

  if (name === 'calendar_delete') {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'high',
      title: 'Delete an event from your Orbit Calendar?',
      summary:
        'This permanently removes the event from the local Orbit Calendar. Deletion is high risk and needs explicit approval every time.',
      actions: calendarActions(name, args),
      target: { kind: 'resource', label: 'Orbit Calendar', detail: 'On this device' },
      reason: 'The agent was asked to delete calendar data. This cannot be undone.',
      scopeKey: `calendar_delete:${input.projectId}`,
      metadata: { destructive: true, localOnly: true },
    });
  }

  if (name === 'channel_peek') {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: 'Read recent messages of an owned channel',
      summary:
        'This reads the latest messages of a channel on this device. The tool itself only allows the agent that owns the channel to peek.',
      actions: ['Read recent channel messages on this device'],
      target: { kind: 'resource', label: 'Orbit channels', detail: 'On this device' },
      reason: 'The owning agent needs recent channel context to answer accurately.',
      scopeKey: `channel_peek:${input.projectId}`,
      resourceKey: `channel_peek:${input.projectId}`,
      reversible: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true },
    });
  }

  if (name === 'channels_status') {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title: 'Read channel status digests',
      summary:
        'This reads compact per-channel counts (open tasks, approvals waiting, unread) stored on this device. It never reads message bodies or other channels’ message content.',
      actions: ['Read channel digest summaries on this device'],
      target: { kind: 'resource', label: 'Orbit channels', detail: 'On this device' },
      reason: 'The agent needs a factual status overview to answer.',
      scopeKey: `channels_status:${input.projectId}`,
      resourceKey: `channels_status:${input.projectId}`,
      reversible: true,
      autoApprove: true,
      metadata: { localOnly: true, noNetwork: true },
    });
  }

  if (SAFE_TASK_TOOLS.has(name)) {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'low',
      title:
        name === 'list_tasks'
          ? 'Read tasks from your Orbit database'
          : `Run ${prettyToolName(name)} in your Orbit database`,
      summary:
        'This is a low-risk, on-device task operation. It never leaves your phone and stays inside your task data.',
      actions: taskActions(name, args),
      target: { kind: 'resource', label: 'Orbit task database', detail: 'On this device' },
      reason: 'The agent needs to read or update task data to complete your request.',
      scopeKey: `${name}:${input.projectId}`,
      autoApprove: true,
      metadata: { localOnly: true },
    });
  }

  if (name === 'delete_task') {
    return makeAction(input, {
      category: 'database_operations',
      risk: 'high',
      title: 'Delete a task from your Orbit database?',
      summary:
        'This permanently removes the task and its reminder. Deletion is high risk and needs explicit approval every time.',
      actions: taskActions(name, args),
      target: { kind: 'resource', label: 'Orbit task database', detail: 'On this device' },
      reason: 'The agent was asked to delete data. This cannot be undone.',
      scopeKey: `delete_task:${input.projectId}`,
      metadata: { destructive: true },
    });
  }

  if (name.startsWith('mcp__')) {
    const parts = rawName.split('__').filter(Boolean);
    const server = parts.length > 2 ? parts[1] : 'MCP server';
    const risyAction = hasSensitiveExternalAction(args, rawName);
    const risk: RiskLevel = risyAction ? 'high' : 'medium';

    return makeAction(input, {
      category: 'external_api',
      risk,
      title: `Allow ${input.agent.name} to use “${display}”?`,
      summary:
        'Orbit will call an external MCP tool. Its server can read or change data outside this phone.',
      actions: [
        `Call ${display} on ${server}`,
        ...summarizeArguments(args, 3),
      ],
      target: {
        kind: 'service',
        label: `${server} MCP server`,
        detail: 'External service',
      },
      reason:
        'The connected MCP server exposes this tool. The agent needs it to answer your request.',
      scopeKey: `mcp:${rawName}:${input.projectId}`,
      external: true,
      cancellable: false,
      reversible: false,
      narrowable: false,
      consequences: [
        'The configured MCP server can read or change data outside this phone.',
        'The result depends on a remote service and may not be undoable.',
      ],
      metadata: { server, tool: rawName },
    });
  }

  if (name.startsWith('cordis_')) {
    const mutates = !name.includes('list');
    return makeAction(input, {
      category: mutates ? 'background_automation' : 'database_operations',
      risk: mutates ? 'high' : 'low',
      title: mutates
        ? 'Run agent-created code on this device?'
        : 'Inspect Orbit plugins on this device?',
      summary: mutates
        ? 'Creator mode can install and run JavaScript plugins inside Orbit. That code has the same access as the app.'
        : 'This reads the local plugin registry only.',
      actions: [
        `Run ${display}`,
        ...summarizeArguments(args, 3),
      ],
      target: { kind: 'application', label: 'Orbit plugin runtime', detail: 'This Android device' },
      reason:
        'Creator mode lets the agent extend Orbit at runtime. Installing code is a high-risk operation.',
      scopeKey: `cordis:${name}:${input.projectId}`,
      autoApprove: !mutates,
      metadata: { creatorMode: true },
    });
  }

  if (COMMAND_TOOL_PATTERN.test(name) || name === 'computer_execute') {
    const assessment = assessCommand(command || '');
    const remote = name === 'computer_execute' || Boolean(input.devices?.length) || Boolean(firstString(args, ['device_id']));
    const risk = command ? assessment.risk : 'high';
    const cwd = firstString(args, ['cwd', 'working_directory', 'directory']);
    const target = remote
      ? commandTarget(input)
      : {
          kind: 'resource' as const,
          label: 'Sandboxed script runner',
          detail: 'On this device',
        };

    return makeAction(input, {
      category: remote ? 'computer_access' : 'terminal_commands',
      risk,
      title: command
        ? `Allow ${input.agent.name} to ${risk === 'medium' ? 'run a build command' : 'execute a command'} on ${remote ? 'your connected computer' : 'this device'}?`
        : `Allow ${input.agent.name} to execute a command?`,
      summary: risk === 'medium'
        ? 'This command matches the sandbox-friendly build, test, or read allowlist.'
        : 'This is not a sandboxed build command. It can change files or system state, so every run needs approval.',
      actions: [
        command ? `Execute: ${truncate(command, 140)}` : 'Execute a shell command',
        cwd ? `Working directory: ${cwd}` : 'Use the companion’s configured workspace',
        ...(assessment.safe ? ['Command class: sandboxed build/test'] : ['Command class: unrestricted']),
      ],
      target,
      reason: remote
        ? 'The command runs outside this phone. ORBIT Desktop Companion will authenticate the request before execution.'
        : 'The agent needs to run a command to complete your request.',
      scopeKey: remote
        ? `computer:${target.label}:${assessment.safe ? 'safe' : 'unrestricted'}`
        : `terminal:${assessment.safe ? 'safe' : 'unrestricted'}`,
      command: command || undefined,
      metadata: {
        commandClass: assessment.safe ? 'safe' : 'unrestricted',
        remote,
        blocked: assessment.blocked,
      },
    });
  }

  if (name === 'file_trash') {
    const targetPath = firstString(args, ['path', 'file_path', 'file', 'directory']);
    return makeAction(input, {
      category: 'file_delete',
      risk: 'high',
      title: `Move ${targetPath || 'a file'} to ORBIT trash?`,
      summary:
        'The file is copied into ORBIT’s private trash first. Restore returns the original bytes, path and metadata.',
      actions: [targetPath ? `Trash: ${targetPath}` : 'Move the selected file to trash'],
      target: { kind: 'file', label: targetPath || 'ORBIT document', detail: input.projectLabel },
      reason: 'The agent needs to remove a file you requested, with a real undo path.',
      scopeKey: `file_trash:${input.projectId}:${targetPath || 'file'}`,
      resourceKey: `file_trash:${input.projectId}:${targetPath || 'file'}`,
      narrowable: Boolean(targetPath),
      reversible: true,
      cancellable: true,
      consequences: [
        'The file disappears from its current path now.',
        'It can be restored from Agent activity until the retention period ends.',
      ],
      metadata: { destructive: false, reversible: true, trash: true },
    });
  }

  if (name === 'file_restore' || name === 'file_undo_last') {
    const trashId = firstString(args, ['trash_id', 'id']);
    return makeAction(input, {
      category: 'file_write',
      risk: 'medium',
      title: 'Restore a trashed ORBIT file?',
      summary:
        'ORBIT copies the stored file back to its original path and keeps the original metadata.',
      actions: [trashId ? `Restore trash item ${trashId}` : 'Restore the most recent trashed item'],
      target: { kind: 'file', label: trashId || 'Most recent trash item', detail: input.projectLabel },
      reason: 'The user asked to undo a reversible file deletion.',
      scopeKey: `file_restore:${input.projectId}:${trashId || 'last'}`,
      resourceKey: `file_restore:${input.projectId}:${trashId || 'last'}`,
      narrowable: true,
      reversible: true,
      cancellable: true,
      metadata: { restore: true, reversible: true },
    });
  }

  if (FILE_DELETE_PATTERN.test(name) && (name.includes('file') || name.includes('fs') || name.includes('path'))) {
    return makeAction(input, {
      category: 'file_delete',
      risk: 'high',
      title: `Allow ${input.agent.name} to delete a file?`,
      summary: 'Deleted files may not be recoverable. This needs explicit approval every time.',
      actions: [
        path ? `Delete: ${path}` : `Run ${display}`,
        ...summarizeArguments(args, 2),
      ],
      target: { kind: 'file', label: path || 'Project file', detail: input.projectLabel },
      reason: 'The task requires removing a file. This is destructive and cannot be always-allowed.',
      scopeKey: `delete:${input.projectId}:${path || 'file'}`,
      metadata: { destructive: true },
    });
  }

  if (FILE_WRITE_PATTERN.test(name) && (name.includes('file') || name.includes('fs') || name.includes('path'))) {
    return makeAction(input, {
      category: 'file_write',
      risk: 'medium',
      title: `Allow ${input.agent.name} to create or modify project files?`,
      summary: 'The agent will write inside the approved project. Existing files may be replaced.',
      actions: [
        path ? `Write to: ${path}` : 'Create or modify project files',
        ...summarizeArguments(args, 2),
      ],
      target: { kind: 'file', label: path || 'Project workspace', detail: input.projectLabel },
      reason: 'The agent needs to save project changes requested by the user.',
      scopeKey: `file_write:${input.projectId}:${path || 'workspace'}`,
    });
  }

  if (FILE_READ_PATTERN.test(name) && (name.includes('file') || name.includes('fs') || name.includes('path'))) {
    return makeAction(input, {
      category: 'file_read',
      risk: 'low',
      title: `Allow ${input.agent.name} to read project files?`,
      summary: 'The agent will read files from the approved project so it can understand the work.',
      actions: [
        path ? `Read: ${path}` : 'Read project files',
        ...summarizeArguments(args, 2),
      ],
      target: { kind: 'file', label: path || 'Project workspace', detail: input.projectLabel },
      reason: 'The agent needs file contents to complete your request.',
      scopeKey: `file_read:${input.projectId}:${path || 'workspace'}`,
    });
  }

  if (INSTALL_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'app_installation',
      risk: 'high',
      title: `Allow ${input.agent.name} to install software?`,
      summary: 'Installed packages run code and may change the device or project. This needs approval every time.',
      actions: [
        `Run ${display}`,
        ...summarizeArguments(args, 3),
      ],
      target: { kind: 'application', label: display, detail: input.projectLabel },
      reason: 'The task requires installing new software or dependencies.',
      scopeKey: `install:${input.projectId}:${display}`,
      metadata: { destructive: true },
    });
  }

  if (BROWSER_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'browser_automation',
      risk: 'medium',
      title: `Allow ${input.agent.name} to control a browser?`,
      summary: 'The agent can navigate pages, click controls, and fill forms.',
      actions: [
        `Run ${display}`,
        ...summarizeArguments(args, 3),
      ],
      target: { kind: 'website', label: url || 'Browser session', detail: input.projectLabel },
      reason: 'The requested workflow needs browser automation.',
      scopeKey: `browser:${input.projectId}:${display}`,
    });
  }

  if (CAMERA_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'camera_microphone',
      risk: 'high',
      title: `Allow ${input.agent.name} to use the camera or microphone?`,
      summary: 'This accesses sensitive Android sensors. Android will also ask for its own runtime permission.',
      actions: [
        `Run ${display}`,
        'Access camera / microphone',
        ...summarizeArguments(args, 2),
      ],
      target: { kind: 'resource', label: 'This Android device', detail: 'Camera / microphone' },
      reason: 'The task explicitly needs image, video, or audio input.',
      scopeKey: `sensors:${input.projectId}:${display}`,
      metadata: { androidRuntime: true },
    });
  }

  if (LOCATION_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'location',
      risk: 'high',
      title: `Allow ${input.agent.name} to read your location?`,
      summary: 'This reads precise or approximate location from Android after a runtime permission check.',
      actions: [`Run ${display}`, 'Read device location', ...summarizeArguments(args, 2)],
      target: { kind: 'resource', label: 'This Android device', detail: 'Location services' },
      reason: 'The task explicitly needs location data.',
      scopeKey: `location:${input.projectId}:${display}`,
      metadata: { androidRuntime: true },
    });
  }

  if (CONTACTS_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'contacts',
      risk: 'high',
      title: `Allow ${input.agent.name} to read your contacts?`,
      summary: 'Contact data is sensitive. Android will also show its runtime permission prompt.',
      actions: [`Run ${display}`, 'Read contact records', ...summarizeArguments(args, 2)],
      target: { kind: 'resource', label: 'This Android device', detail: 'Contacts' },
      reason: 'The task explicitly needs contact information.',
      scopeKey: `contacts:${input.projectId}:${display}`,
      metadata: { androidRuntime: true },
    });
  }

  if (DATABASE_PATTERN.test(name)) {
    const destructive = /(?:delete|drop|truncate|update|insert|alter)/i.test(name);
    return makeAction(input, {
      category: 'database_operations',
      risk: destructive ? 'high' : 'medium',
      title: `Allow ${input.agent.name} to run a database operation?`,
      summary: destructive
        ? 'This can permanently change or remove records.'
        : 'This reads or queries a database.',
      actions: [`Run ${display}`, ...summarizeArguments(args, 3)],
      target: { kind: 'service', label: 'Database', detail: input.projectLabel },
      reason: 'The task needs structured data from a database.',
      scopeKey: `db:${input.projectId}:${display}:${destructive ? 'write' : 'read'}`,
      metadata: destructive ? { destructive: true } : undefined,
    });
  }

  if (WEB_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'website_access',
      risk: 'low',
      title: `Allow ${input.agent.name} to access a website?`,
      summary: 'The agent will read the page or send a search request.',
      actions: [`Run ${display}`, ...summarizeArguments(args, 3)],
      target: { kind: 'website', label: url || 'Approved website', detail: input.projectLabel },
      reason: 'The task needs current information from the web.',
      scopeKey: `web:${input.projectId}:${display}`,
    });
  }

  if (NETWORK_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'network_access',
      risk: 'medium',
      title: `Allow ${input.agent.name} to use the network?`,
      summary: 'The agent will make an outbound network request.',
      actions: [`Run ${display}`, ...summarizeArguments(args, 3)],
      target: { kind: 'service', label: 'Network', detail: input.projectLabel },
      reason: 'The task needs to communicate with a network service.',
      scopeKey: `network:${input.projectId}:${display}`,
    });
  }

  if (BACKGROUND_PATTERN.test(name)) {
    return makeAction(input, {
      category: 'background_automation',
      risk: 'medium',
      title: `Allow ${input.agent.name} to run a background automation?`,
      summary: 'The automation can continue working after this turn ends.',
      actions: [`Run ${display}`, ...summarizeArguments(args, 3)],
      target: { kind: 'application', label: 'Orbit automation runtime', detail: input.projectLabel },
      reason: 'The task requires work outside the current chat turn.',
      scopeKey: `automation:${input.projectId}:${display}`,
    });
  }

  const risk = maxRisk(CATEGORY_META.background_automation.defaultRisk, 'medium');

  return makeAction(input, {
    category: 'background_automation',
    risk,
    title: `Allow ${input.agent.name} to run “${display}”?`,
    summary: 'This tool is not in the built-in safe list, so Orbit is asking before it runs.',
    actions: [`Run ${display}`, ...summarizeArguments(args, 3)],
    target: { kind: 'application', label: display, detail: input.projectLabel },
    reason: 'The agent needs this tool to complete your request.',
    scopeKey: `tool:${rawName}:${input.projectId}`,
  });
}

export function requestTitleForTool(
  toolName: string,
  agent: AgentIdentity,
  category: PermissionCategory
): string {
  const tool = asString(toolName);
  return `Allow ${agent.name} to use ${CATEGORY_META[category].shortLabel.toLowerCase()} (${prettyToolName(tool)})?`;
}
