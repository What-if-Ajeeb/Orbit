import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

import { getMobileSandboxManager } from '@/engine/sandbox/manager';
import {
  SANDBOX_FORBIDDEN_NETWORK_HEADERS,
  SANDBOX_NETWORK_METHODS,
  type SandboxApprovalEvidence,
  type SandboxManifest,
  type SandboxPermission,
} from '@/engine/sandbox/types';

import { seedPluginManifest } from '@/engine/plugins/manifest-seed';
import type {
  PluginImplementation,
  PluginManifest,
} from '@/engine/plugins/types';
import {
  nativeHostTool,
  nativeOutputSchema,
  objectSchema,
  readNumber,
  readString,
} from '@/engine/plugins/native/helpers';

export const SANDBOX_PLUGIN_ID = 'orbit.builtin.sandbox';

const SANDBOX_PERMISSIONS: readonly SandboxPermission[] = [
  'files.read',
  'files.write',
  'network.access',
  'sandbox.inspect',
];

const SANDBOX_OPERATIONS = [
  'file.read',
  'file.stat',
  'file.list',
  'file.search',
  'file.write',
  'network.request',
] as const;

export const sandboxManifest: PluginManifest = seedPluginManifest({
  pluginId: SANDBOX_PLUGIN_ID,
  name: 'ORBIT Sandbox',
  version: '2.1.0',
  description:
    'Android-only security policy and permission mediation. It validates manifests, approvals, paths, URLs and request envelopes, and mediates approved, bounded app-private UTF-8 file reads, writes, listings, stats and text searches plus one approved HTTPS fetch after Rust allows them. It never executes code and is absent on iOS and web.',
  category: 'service',
  icon: 'shield-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-sandbox' },
  permissions: ['ai.invoke', 'files.read', 'files.write', 'network.access', 'sandbox.inspect'],
  capabilities: ['tools.ai'],
  dependencies: [{ pluginId: 'orbit.core.tools', version: '^1.0.0' }],
  lifecycleHooks: ['onStart', 'onStop', 'onError'],
  dataSchemaVersion: 1,
});

/** Security-relevant manifest subset sent to the Rust policy core. */
const sandboxPolicyManifest: SandboxManifest = {
  pluginId: sandboxManifest.pluginId,
  version: sandboxManifest.version,
  permissions: sandboxManifest.permissions.filter(
    (permission): permission is SandboxPermission =>
      (SANDBOX_PERMISSIONS as readonly string[]).includes(permission)
  ),
  capabilities: sandboxManifest.capabilities,
};

const AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    at: { type: 'number' },
    pluginId: { type: 'string' },
    operation: { type: 'string' },
    decision: { type: 'string', enum: ['allow', 'deny'] },
    reasonCode: { type: 'string' },
    permission: { type: ['string', 'null'] },
    resourceHash: { type: ['string', 'null'] },
    bytes: { type: 'number' },
    durationMs: { type: 'number' },
    policyVersion: { type: 'number' },
    requestId: { type: ['string', 'null'] },
  },
  required: ['id', 'at', 'operation', 'decision', 'reasonCode', 'policyVersion'],
};

const LIMITS_SCHEMA = {
  type: 'object',
  properties: {
    maxEnvelopeBytes: { type: 'number' },
    maxFileBytes: { type: 'number' },
    maxPathBytes: { type: 'number' },
    maxNetworkUrlBytes: { type: 'number' },
    maxRequestFields: { type: 'number' },
    approvalTtlSeconds: { type: 'number' },
  },
};

const POLICY_OUTPUT_SCHEMA = nativeOutputSchema({
  coreVersion: { type: 'string' },
  policyVersion: { type: 'number' },
  isolation: { type: 'string' },
  securityCapabilities: { type: 'array', items: { type: 'string' } },
  allowedOperations: { type: 'array', items: { type: 'string' } },
  permissions: { type: 'array', items: { type: 'string' } },
  execution: { type: 'boolean' },
  limits: LIMITS_SCHEMA,
  sessionCount: { type: 'number' },
  busy: { type: 'number' },
});

const MANIFEST_OUTPUT_SCHEMA = nativeOutputSchema({
  validation: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      errors: { type: 'array', items: { type: 'string' } },
      policyVersion: { type: 'number' },
      audit: AUDIT_SCHEMA,
    },
    required: ['ok', 'errors', 'policyVersion', 'audit'],
  },
});

const PERMISSION_OUTPUT_SCHEMA = nativeOutputSchema({
  check: {
    type: 'object',
    properties: {
      allowed: { type: 'boolean' },
      permission: { type: 'string' },
      declared: { type: 'boolean' },
      granted: { type: 'boolean' },
      approvalRequired: { type: 'boolean' },
      reason: { type: 'string' },
      reasonCode: { type: 'string' },
      policyVersion: { type: 'number' },
      audit: AUDIT_SCHEMA,
    },
    required: ['allowed', 'permission', 'reasonCode', 'audit'],
  },
});

const PATH_OUTPUT_SCHEMA = nativeOutputSchema({
  report: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      normalizedPath: { type: ['string', 'null'] },
      errors: { type: 'array', items: { type: 'string' } },
      policyVersion: { type: 'number' },
      audit: AUDIT_SCHEMA,
    },
    required: ['ok', 'errors', 'policyVersion', 'audit'],
  },
});

const NETWORK_OUTPUT_SCHEMA = nativeOutputSchema({
  report: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      normalizedUrl: { type: ['string', 'null'] },
      errors: { type: 'array', items: { type: 'string' } },
      policyVersion: { type: 'number' },
      audit: AUDIT_SCHEMA,
    },
    required: ['ok', 'errors', 'policyVersion', 'audit'],
  },
});

const REQUEST_OUTPUT_SCHEMA = nativeOutputSchema({
  report: {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      errors: { type: 'array', items: { type: 'string' } },
      policyVersion: { type: 'number' },
      audit: AUDIT_SCHEMA,
    },
    required: ['ok', 'errors', 'policyVersion', 'audit'],
  },
});

const DECISION_OUTPUT_SCHEMA = nativeOutputSchema({
  decision: {
    type: 'object',
    properties: {
      decision: { type: 'string', enum: ['allow', 'deny'] },
      operation: { type: 'string' },
      permission: { type: ['string', 'null'] },
      normalizedResource: { type: ['string', 'null'] },
      reason: { type: 'string' },
      reasonCode: { type: 'string' },
      policyVersion: { type: 'number' },
      approvalRequestId: { type: ['string', 'null'] },
      limits: LIMITS_SCHEMA,
      audit: AUDIT_SCHEMA,
    },
    required: ['decision', 'operation', 'reasonCode', 'policyVersion', 'audit'],
  },
});

const FILE_READ_OUTPUT_SCHEMA = nativeOutputSchema({
  read: {
    type: 'object',
    properties: {
      decision: { type: 'string', enum: ['allow'] },
      operation: { type: 'string' },
      permission: { type: ['string', 'null'] },
      normalizedResource: { type: ['string', 'null'] },
      path: { type: ['string', 'null'] },
      content: { type: 'string' },
      bytesRead: { type: 'number' },
      reason: { type: 'string' },
      reasonCode: { type: 'string' },
      policyVersion: { type: 'number' },
      approvalRequestId: { type: ['string', 'null'] },
      limits: LIMITS_SCHEMA,
      audit: AUDIT_SCHEMA,
    },
    required: [
      'decision',
      'operation',
      'reasonCode',
      'policyVersion',
      'audit',
      'content',
      'bytesRead',
    ],
  },
});

const APPROVAL_SCHEMA = {
  type: 'object',
  properties: {
    permission: { type: 'string', enum: [...SANDBOX_PERMISSIONS] },
    resource: { type: 'string' },
    grantedAt: { type: 'number' },
    expiresAt: { type: 'number' },
    requestId: { type: 'string' },
  },
  required: ['permission', 'resource', 'grantedAt', 'expiresAt'],
  additionalProperties: false,
};

/** Decision fields every mediated file operation returns on an allow. */
const FILE_DECISION_PROPERTIES = {
  decision: { type: 'string', enum: ['allow'] },
  operation: { type: 'string' },
  permission: { type: ['string', 'null'] },
  normalizedResource: { type: ['string', 'null'] },
  reason: { type: 'string' },
  reasonCode: { type: 'string' },
  policyVersion: { type: 'number' },
  approvalRequestId: { type: ['string', 'null'] },
  limits: LIMITS_SCHEMA,
  audit: AUDIT_SCHEMA,
};

function fileOperationOutputSchema(
  key: string,
  properties: Record<string, unknown>,
  required: string[]
): Record<string, unknown> {
  return nativeOutputSchema({
    [key]: {
      type: 'object',
      properties: {
        ...FILE_DECISION_PROPERTIES,
        ...properties,
      },
      required: [
        'decision',
        'operation',
        'reasonCode',
        'policyVersion',
        'audit',
        ...required,
      ],
    },
  });
}

const FILE_WRITE_OUTPUT_SCHEMA = fileOperationOutputSchema(
  'write',
  {
    path: { type: ['string', 'null'] },
    bytesWritten: { type: 'number' },
  },
  ['bytesWritten']
);

const FILE_LIST_OUTPUT_SCHEMA = fileOperationOutputSchema(
  'list',
  {
    path: { type: ['string', 'null'] },
    entries: { type: 'array', items: { type: 'string' } },
    count: { type: 'number' },
    truncated: { type: 'boolean' },
    maxDepth: { type: 'number' },
  },
  ['entries', 'count']
);

const FILE_STAT_OUTPUT_SCHEMA = fileOperationOutputSchema(
  'stat',
  {
    path: { type: ['string', 'null'] },
    type: { type: 'string', enum: ['file', 'directory', 'other'] },
    size: { type: 'number' },
    modifiedAt: { type: 'number' },
  },
  ['type', 'size', 'modifiedAt']
);

const FILE_SEARCH_OUTPUT_SCHEMA = fileOperationOutputSchema(
  'search',
  {
    path: { type: ['string', 'null'] },
    matches: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          line: { type: 'number' },
          text: { type: 'string' },
        },
        required: ['path', 'line', 'text'],
      },
    },
    count: { type: 'number' },
    truncated: { type: 'boolean' },
  },
  ['matches', 'count']
);

const NETWORK_FETCH_OUTPUT_SCHEMA = nativeOutputSchema({
  fetch: {
    type: 'object',
    properties: {
      ...FILE_DECISION_PROPERTIES,
      url: { type: ['string', 'null'] },
      status: { type: 'number' },
      headers: { type: 'object', additionalProperties: { type: 'string' } },
      body: { type: 'string' },
      bytesRead: { type: 'number' },
      redirects: { type: 'number' },
    },
    required: [
      'decision',
      'operation',
      'reasonCode',
      'policyVersion',
      'audit',
      'status',
      'body',
      'bytesRead',
    ],
  },
});

function readRecord(
  args: Record<string, unknown>,
  key: string
): Record<string, unknown> {
  const value = args[key];

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${key} must be a JSON object.`);
  }

  return value as Record<string, unknown>;
}

function readPermission(
  args: Record<string, unknown>,
  key: string
): SandboxPermission {
  const value = readString(args, key, { required: true, maxLength: 64 })!;

  if (!(SANDBOX_PERMISSIONS as readonly string[]).includes(value)) {
    throw new Error(`${key} must be one of: ${SANDBOX_PERMISSIONS.join(', ')}.`);
  }

  return value as SandboxPermission;
}

function readPermissions(
  args: Record<string, unknown>,
  key: string
): SandboxPermission[] {
  const value = args[key];

  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(`${key} must be an array of sandbox permissions.`);
  }

  return value.map((entry, index) => {
    if (
      typeof entry !== 'string' ||
      !(SANDBOX_PERMISSIONS as readonly string[]).includes(entry)
    ) {
      throw new Error(
        `${key}[${index}] must be one of: ${SANDBOX_PERMISSIONS.join(', ')}.`
      );
    }

    return entry as SandboxPermission;
  });
}

function readApproval(
  args: Record<string, unknown>
): SandboxApprovalEvidence | null {
  if (args.approval === undefined || args.approval === null) {
    return null;
  }

  const approval = readRecord(args, 'approval');

  return {
    permission: readPermission(approval, 'permission'),
    resource: readString(approval, 'resource', {
      required: true,
      maxLength: 2_048,
    })!,
    grantedAt: readNumber(approval, 'grantedAt', {
      required: true,
      min: 0,
    })!,
    expiresAt: readNumber(approval, 'expiresAt', {
      required: true,
      min: 0,
    })!,
    ...(typeof approval.requestId === 'string'
      ? { requestId: approval.requestId.slice(0, 120) }
      : {}),
  };
}

function readManifest(args: Record<string, unknown>): SandboxManifest {
  return readRecord(args, 'manifest') as SandboxManifest;
}

const policyTool = nativeHostTool('sandbox_policy', {
  name: 'sandbox_policy',
  description:
    'Describe the Android isolated-process security policy through the existing sandbox manager. Read-only; it does not execute a program or read a file.',
  parameters: objectSchema({}, []),
  outputSchema: POLICY_OUTPUT_SCHEMA,
  async execute() {
    const manager = getMobileSandboxManager();
    const description = await manager.initialize();

    if (
      !description ||
      description.policyVersion !== 3 ||
      !description.isolation.includes('isolated') ||
      description.execution !== false
    ) {
      throw new Error('The sandbox security policy is unavailable or unsupported.');
    }

    const snapshot = manager.getSnapshot();

    return {
      coreVersion: description.coreVersion,
      policyVersion: description.policyVersion,
      isolation: description.isolation,
      securityCapabilities: [...description.securityCapabilities],
      allowedOperations: [...description.allowedOperations],
      permissions: [...description.permissions],
      execution: description.execution,
      limits: description.limits,
      sessionCount: snapshot.sessions.length,
      busy: snapshot.busy,
    };
  },
});

const validateManifestTool = nativeHostTool('sandbox_validate_manifest', {
  name: 'sandbox_validate_manifest',
  description:
    'Validate a plugin manifest against the fixed sandbox security policy. Rejects execution-shaped fields and sandbox.execute. Read-only.',
  parameters: objectSchema({ manifest: { type: 'object' } }, ['manifest']),
  outputSchema: MANIFEST_OUTPUT_SCHEMA,
  async execute(args) {
    const validation = await getMobileSandboxManager().validateManifest(
      readManifest(args)
    );
    return { validation };
  },
});

const checkPermissionTool = nativeHostTool('sandbox_check_permission', {
  name: 'sandbox_check_permission',
  description:
    'Check whether a plugin declared and was granted a sandbox permission, and whether fresh approval evidence is valid. Read-only; it does not read a file or execute code.',
  parameters: objectSchema(
    {
      manifest: { type: 'object' },
      grantedPermissions: {
        type: 'array',
        items: { type: 'string', enum: [...SANDBOX_PERMISSIONS] },
      },
      requestedPermission: { type: 'string', enum: [...SANDBOX_PERMISSIONS] },
      approval: APPROVAL_SCHEMA,
      now: { type: 'number' },
    },
    ['manifest', 'requestedPermission']
  ),
  outputSchema: PERMISSION_OUTPUT_SCHEMA,
  async execute(args) {
    const check = await getMobileSandboxManager().checkPermission({
      manifest: readManifest(args),
      grantedPermissions: readPermissions(args, 'grantedPermissions'),
      requestedPermission: readPermission(args, 'requestedPermission'),
      approval: readApproval(args),
      ...(typeof args.now === 'number' ? { now: args.now } : {}),
    });
    return { check };
  },
});

const validatePathTool = nativeHostTool('sandbox_validate_path', {
  name: 'sandbox_validate_path',
  description:
    'Validate a relative sandbox path for traversal, encoded separators, absolute paths and length. Read-only; it does not touch the filesystem.',
  parameters: objectSchema({ path: { type: 'string' } }, ['path']),
  outputSchema: PATH_OUTPUT_SCHEMA,
  async execute(args) {
    const path = readString(args, 'path', { required: true, maxLength: 1_024 })!;
    const report = await getMobileSandboxManager().validatePath(path);
    return { report };
  },
});

const validateNetworkTool = nativeHostTool('sandbox_validate_network', {
  name: 'sandbox_validate_network',
  description:
    'Validate a URL against the sandbox network policy: HTTPS only, no credentials, no private or loopback hosts. Read-only; it performs no network request.',
  parameters: objectSchema({ url: { type: 'string' } }, ['url']),
  outputSchema: NETWORK_OUTPUT_SCHEMA,
  async execute(args) {
    const url = readString(args, 'url', { required: true, maxLength: 2_048 })!;
    const report = await getMobileSandboxManager().validateNetwork(url);
    return { report };
  },
});

const validateRequestTool = nativeHostTool('sandbox_validate_request', {
  name: 'sandbox_validate_request',
  description:
    'Validate a sandbox request envelope: method allowlist, envelope size and forbidden execution fields. Read-only.',
  parameters: objectSchema(
    {
      method: { type: 'string' },
      envelopeBytes: { type: 'number' },
      fields: { type: 'object' },
    },
    ['method', 'envelopeBytes']
  ),
  outputSchema: REQUEST_OUTPUT_SCHEMA,
  async execute(args) {
    const method = readString(args, 'method', {
      required: true,
      maxLength: 80,
    })!;
    const envelopeBytes = readNumber(args, 'envelopeBytes', {
      required: true,
      min: 0,
      max: 10_000_000,
    })!;
    const report = await getMobileSandboxManager().validateRequest({
      method,
      envelopeBytes,
      ...(args.fields !== undefined
        ? { fields: readRecord(args, 'fields') }
        : {}),
    });
    return { report };
  },
});

const authorizeOperationTool = nativeHostTool('sandbox_authorize_operation', {
  name: 'sandbox_authorize_operation',
  description:
    'Evaluate the fixed policy for file.read, file.stat, file.list, file.search, file.write or network.request and return allow or deny with an audit record. It does not perform the operation.',
  parameters: objectSchema(
    {
      manifest: { type: 'object' },
      operation: { type: 'string', enum: [...SANDBOX_OPERATIONS] },
      grantedPermissions: {
        type: 'array',
        items: { type: 'string', enum: [...SANDBOX_PERMISSIONS] },
      },
      approval: APPROVAL_SCHEMA,
      resource: { type: 'object' },
      now: { type: 'number' },
    },
    ['manifest', 'operation', 'resource']
  ),
  outputSchema: DECISION_OUTPUT_SCHEMA,
  async execute(args) {
    const operation = readString(args, 'operation', {
      required: true,
      maxLength: 40,
    })!;

    if (!(SANDBOX_OPERATIONS as readonly string[]).includes(operation)) {
      throw new Error(
        `operation must be one of: ${SANDBOX_OPERATIONS.join(', ')}.`
      );
    }

    const resource = readRecord(args, 'resource');
    const decision = await getMobileSandboxManager().authorizeOperation({
      manifest: readManifest(args),
      operation: operation as (typeof SANDBOX_OPERATIONS)[number],
      grantedPermissions: readPermissions(args, 'grantedPermissions'),
      approval: readApproval(args),
      resource: {
        ...(typeof resource.path === 'string' ? { path: resource.path } : {}),
        ...(typeof resource.url === 'string' ? { url: resource.url } : {}),
      },
      ...(typeof args.now === 'number' ? { now: args.now } : {}),
    });
    return { decision };
  },
});

const readFileTool = nativeHostTool('sandbox_read_file', {
  name: 'sandbox_read_file',
  description:
    'Read a bounded UTF-8 text file from the app-private sandbox directory after a fresh, resource-bound user approval and Rust allow. Android only; it never executes code or accepts absolute paths.',
  permissions: ['files.read'],
  parameters: objectSchema({ path: { type: 'string' } }, ['path']),
  outputSchema: FILE_READ_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedPath = readString(args, 'path', {
      required: true,
      maxLength: 1_024,
    })!;
    const manager = getMobileSandboxManager();
    await manager.initialize();

    const pathReport = await manager.validatePath(requestedPath);
    if (!pathReport.ok || !pathReport.normalizedPath) {
      throw new Error(
        pathReport.errors.join(' ') || 'The sandbox path is invalid.'
      );
    }

    const targetPath = pathReport.normalizedPath;
    const approval = await manager.requestOperationApproval({
      pluginId: SANDBOX_PLUGIN_ID,
      pluginName: 'ORBIT Sandbox',
      trustLevel: 'official',
      permission: 'files.read',
      resource: targetPath,
      reason: 'Read a UTF-8 text file from the app-private sandbox directory.',
    });

    const grantedPermissions = (context.grantedPermissions ?? []).filter(
      (permission): permission is SandboxPermission =>
        (SANDBOX_PERMISSIONS as readonly string[]).includes(permission)
    );

    const result = await manager.readFile({
      pluginId: SANDBOX_PLUGIN_ID,
      manifest: sandboxPolicyManifest,
      path: targetPath,
      grantedPermissions,
      approval,
    });

    return { read: result };
  },
});

async function requireNormalizedSandboxPath(
  manager: ReturnType<typeof getMobileSandboxManager>,
  requestedPath: string
): Promise<string> {
  const pathReport = await manager.validatePath(requestedPath);

  if (!pathReport.ok || !pathReport.normalizedPath) {
    throw new Error(
      pathReport.errors.join(' ') || 'The sandbox path is invalid.'
    );
  }

  return pathReport.normalizedPath;
}

function grantedSandboxPermissions(
  permissions: readonly string[] | undefined
): SandboxPermission[] {
  return (permissions ?? []).filter((permission): permission is SandboxPermission =>
    (SANDBOX_PERMISSIONS as readonly string[]).includes(permission)
  );
}

const FORBIDDEN_NETWORK_HEADERS = new Set(
  SANDBOX_FORBIDDEN_NETWORK_HEADERS.map((name) => name.toLowerCase())
);

/**
 * Reads an optional header map and rejects credentials before any approval
 * prompt. A plugin never supplies `Authorization`, `Cookie` or
 * `Proxy-Authorization`; the host owns credentials.
 */
function readNetworkHeaders(
  args: Record<string, unknown>
): Record<string, string> | undefined {
  for (const key of Object.keys(args)) {
    if (FORBIDDEN_NETWORK_HEADERS.has(key.toLowerCase())) {
      throw new Error(`The ${key} header cannot be supplied by a plugin.`);
    }
  }

  const raw = args.headers;

  if (raw === undefined) {
    return undefined;
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('headers must be an object of string values.');
  }

  const headers: Record<string, string> = {};

  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (FORBIDDEN_NETWORK_HEADERS.has(name.toLowerCase())) {
      throw new Error(`The ${name} header cannot be supplied by a plugin.`);
    }

    if (typeof value !== 'string') {
      throw new Error('headers must be an object of string values.');
    }

    headers[name] = value;
  }

  return headers;
}

const writeFileTool = nativeHostTool('sandbox_write_file', {
  name: 'sandbox_write_file',
  description:
    'Write bounded UTF-8 text to a file in the app-private sandbox directory after a fresh approval bound to the exact path and content hash and a Rust allow. Android only; it never executes code or accepts absolute paths.',
  permissions: ['files.write'],
  parameters: objectSchema(
    {
      path: { type: 'string' },
      content: { type: 'string' },
    },
    ['path', 'content']
  ),
  outputSchema: FILE_WRITE_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedPath = readString(args, 'path', {
      required: true,
      maxLength: 1_024,
    })!;
    const content = args.content;

    if (typeof content !== 'string') {
      throw new Error('content must be a string.');
    }

    const manager = getMobileSandboxManager();
    const description = await manager.initialize();
    const contentBytes = utf8ToBytes(content);
    const maxFileBytes = description.limits?.maxFileBytes;

    if (maxFileBytes !== undefined && contentBytes.length > maxFileBytes) {
      throw new Error(
        `The content is ${contentBytes.length} bytes; the limit is ${maxFileBytes}.`
      );
    }

    const targetPath = await requireNormalizedSandboxPath(manager, requestedPath);
    // The approval is bound to the exact bytes: Kotlin re-hashes the content
    // before storing it and refuses anything the user did not approve.
    const contentHash = bytesToHex(sha256(contentBytes));
    const approval = await manager.requestOperationApproval({
      pluginId: SANDBOX_PLUGIN_ID,
      pluginName: 'ORBIT Sandbox',
      trustLevel: 'official',
      permission: 'files.write',
      resource: `${targetPath}#${contentHash}`,
      reason:
        'Write UTF-8 text to a file in the app-private sandbox directory. The approval is bound to this exact path and content hash.',
    });

    const result = await manager.writeFile({
      pluginId: SANDBOX_PLUGIN_ID,
      manifest: sandboxPolicyManifest,
      path: targetPath,
      content,
      contentHash,
      grantedPermissions: grantedSandboxPermissions(context.grantedPermissions),
      approval,
    });

    return { write: result };
  },
});

const listFilesTool = nativeHostTool('sandbox_list_files', {
  name: 'sandbox_list_files',
  description:
    'List entries of a directory in the app-private sandbox directory after a fresh, path-bound user approval and Rust allow. Android only; symlinks and anything outside the sandbox root are never listed.',
  permissions: ['files.read'],
  parameters: objectSchema(
    {
      path: { type: 'string' },
      maxDepth: { type: 'number' },
    },
    ['path']
  ),
  outputSchema: FILE_LIST_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedPath = readString(args, 'path', {
      required: true,
      maxLength: 1_024,
    })!;
    const maxDepth = readNumber(args, 'maxDepth', { min: 1 });

    if (maxDepth !== undefined && !Number.isInteger(maxDepth)) {
      throw new Error('maxDepth must be an integer.');
    }

    const manager = getMobileSandboxManager();
    const description = await manager.initialize();
    const depthLimit = description.limits?.maxFileListDepth;

    if (maxDepth !== undefined && depthLimit !== undefined && maxDepth > depthLimit) {
      throw new Error(`maxDepth must be between 1 and ${depthLimit}.`);
    }

    const targetPath = await requireNormalizedSandboxPath(manager, requestedPath);
    const approval = await manager.requestOperationApproval({
      pluginId: SANDBOX_PLUGIN_ID,
      pluginName: 'ORBIT Sandbox',
      trustLevel: 'official',
      permission: 'files.read',
      resource: targetPath,
      reason: 'List a directory in the app-private sandbox directory.',
    });

    const result = await manager.listFiles({
      pluginId: SANDBOX_PLUGIN_ID,
      manifest: sandboxPolicyManifest,
      path: targetPath,
      ...(maxDepth !== undefined ? { maxDepth } : {}),
      grantedPermissions: grantedSandboxPermissions(context.grantedPermissions),
      approval,
    });

    return { list: result };
  },
});

const statFileTool = nativeHostTool('sandbox_stat_file', {
  name: 'sandbox_stat_file',
  description:
    'Inspect type, size and modification time of one path in the app-private sandbox directory after a fresh, path-bound user approval and Rust allow. Android only; it returns relative metadata and no absolute path.',
  permissions: ['files.read'],
  parameters: objectSchema({ path: { type: 'string' } }, ['path']),
  outputSchema: FILE_STAT_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedPath = readString(args, 'path', {
      required: true,
      maxLength: 1_024,
    })!;
    const manager = getMobileSandboxManager();
    await manager.initialize();
    const targetPath = await requireNormalizedSandboxPath(manager, requestedPath);
    const approval = await manager.requestOperationApproval({
      pluginId: SANDBOX_PLUGIN_ID,
      pluginName: 'ORBIT Sandbox',
      trustLevel: 'official',
      permission: 'files.read',
      resource: targetPath,
      reason: 'Inspect a path in the app-private sandbox directory.',
    });

    const result = await manager.statFile({
      pluginId: SANDBOX_PLUGIN_ID,
      manifest: sandboxPolicyManifest,
      path: targetPath,
      grantedPermissions: grantedSandboxPermissions(context.grantedPermissions),
      approval,
    });

    return { stat: result };
  },
});

const searchFilesTool = nativeHostTool('sandbox_search_files', {
  name: 'sandbox_search_files',
  description:
    'Search UTF-8 text files under a directory in the app-private sandbox directory after a fresh, path-bound user approval and Rust allow. Android only; results are bounded and binary or oversized files are skipped.',
  permissions: ['files.read'],
  parameters: objectSchema(
    {
      path: { type: 'string' },
      query: { type: 'string' },
      maxResults: { type: 'number' },
    },
    ['path', 'query']
  ),
  outputSchema: FILE_SEARCH_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedPath = readString(args, 'path', {
      required: true,
      maxLength: 1_024,
    })!;
    const query = readString(args, 'query', {
      required: true,
      maxLength: 1_000,
      trim: false,
    })!;
    const maxResults = readNumber(args, 'maxResults', { min: 1 });

    if (maxResults !== undefined && !Number.isInteger(maxResults)) {
      throw new Error('maxResults must be an integer.');
    }

    const manager = getMobileSandboxManager();
    const description = await manager.initialize();
    const queryLimit = description.limits?.maxFileSearchQueryChars;
    const resultLimit = description.limits?.maxFileSearchResults;

    if (queryLimit !== undefined && [...query].length > queryLimit) {
      throw new Error(
        `The query is ${[...query].length} characters; the limit is ${queryLimit}.`
      );
    }

    if (maxResults !== undefined && resultLimit !== undefined && maxResults > resultLimit) {
      throw new Error(`maxResults must be between 1 and ${resultLimit}.`);
    }

    const targetPath = await requireNormalizedSandboxPath(manager, requestedPath);
    const approval = await manager.requestOperationApproval({
      pluginId: SANDBOX_PLUGIN_ID,
      pluginName: 'ORBIT Sandbox',
      trustLevel: 'official',
      permission: 'files.read',
      resource: targetPath,
      reason: 'Search text files in the app-private sandbox directory.',
    });

    const result = await manager.searchFiles({
      pluginId: SANDBOX_PLUGIN_ID,
      manifest: sandboxPolicyManifest,
      path: targetPath,
      query,
      ...(maxResults !== undefined ? { maxResults } : {}),
      grantedPermissions: grantedSandboxPermissions(context.grantedPermissions),
      approval,
    });

    return { search: result };
  },
});

const fetchUrlTool = nativeHostTool('sandbox_fetch_url', {
  name: 'sandbox_fetch_url',
  description:
    'Fetch one HTTPS URL through the Android sandbox after a fresh approval bound to the exact URL, or the URL and SHA-256 of the request body for a body-carrying method, and a Rust allow. Android only; credentials, cookies and proxy headers are rejected, every redirect hop and resolved address is re-authorized, and the response is size-capped.',
  permissions: ['network.access'],
  parameters: objectSchema(
    {
      url: { type: 'string' },
      // Validated in the body, case-insensitively, so a lowercase "post" from
      // the model is normalized instead of failing schema validation.
      method: { type: 'string' },
      body: { type: 'string' },
      headers: { type: 'object', additionalProperties: { type: 'string' } },
    },
    ['url']
  ),
  outputSchema: NETWORK_FETCH_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedUrl = readString(args, 'url', {
      required: true,
      maxLength: 2_048,
    })!;
    const method = (
      readString(args, 'method', { maxLength: 16 }) ?? 'GET'
    ).toUpperCase();

    if (!(SANDBOX_NETWORK_METHODS as readonly string[]).includes(method)) {
      throw new Error(
        `method must be one of: ${SANDBOX_NETWORK_METHODS.join(', ')}.`
      );
    }

    const body = args.body;

    if (body !== undefined && typeof body !== 'string') {
      throw new Error('body must be a string.');
    }

    const bodyless = method === 'GET' || method === 'HEAD';

    if (body !== undefined && bodyless) {
      throw new Error(`${method} requests must not carry a body.`);
    }

    if (body === undefined && !bodyless) {
      throw new Error(`${method} requires a body.`);
    }

    const headers = readNetworkHeaders(args);
    const manager = getMobileSandboxManager();
    await manager.initialize();

    // Policy decides the exact normalized URL before the approval prompt; an
    // invalid or disallowed URL never reaches the user as a question.
    const networkReport = await manager.validateNetwork(requestedUrl);

    if (!networkReport.ok || !networkReport.normalizedUrl) {
      throw new Error(
        networkReport.errors.join(' ') || 'The sandbox URL is invalid.'
      );
    }

    const targetUrl = networkReport.normalizedUrl;
    // The approval is bound to the exact bytes: Rust compares it with
    // <url>#<bodyHash>, and Kotlin re-hashes the body it sends.
    const bodyHash =
      body !== undefined ? bytesToHex(sha256(utf8ToBytes(body))) : null;
    const approvalResource = bodyHash ? `${targetUrl}#${bodyHash}` : targetUrl;

    const approval = await manager.requestOperationApproval({
      pluginId: SANDBOX_PLUGIN_ID,
      pluginName: 'ORBIT Sandbox',
      trustLevel: 'official',
      permission: 'network.access',
      resource: approvalResource,
      reason: bodyHash
        ? 'Fetch an HTTPS URL. The approval is bound to this exact URL and request-body hash.'
        : 'Fetch an HTTPS URL. The approval is bound to this exact URL.',
    });

    const result = await manager.fetchUrl({
      pluginId: SANDBOX_PLUGIN_ID,
      manifest: sandboxPolicyManifest,
      url: targetUrl,
      method,
      ...(body !== undefined ? { body } : {}),
      ...(headers !== undefined ? { headers } : {}),
      grantedPermissions: grantedSandboxPermissions(context.grantedPermissions),
      approval,
    });

    return { fetch: result };
  },
});

export const sandboxImplementation: PluginImplementation = {
  hooks: {
    onStart() {
      console.log('[plugin:orbit.builtin.sandbox] sandbox security plugin started');
    },
    onStop() {
      console.log('[plugin:orbit.builtin.sandbox] sandbox security plugin stopped');
    },
    onError() {
      console.warn('[plugin:orbit.builtin.sandbox] sandbox security plugin reported an error');
    },
  },
  activate(sdk) {
    void sdk.tools.register(policyTool);
    void sdk.tools.register(validateManifestTool);
    void sdk.tools.register(checkPermissionTool);
    void sdk.tools.register(validatePathTool);
    void sdk.tools.register(validateNetworkTool);
    void sdk.tools.register(validateRequestTool);
    void sdk.tools.register(authorizeOperationTool);
    void sdk.tools.register(readFileTool);
    void sdk.tools.register(writeFileTool);
    void sdk.tools.register(listFilesTool);
    void sdk.tools.register(statFileTool);
    void sdk.tools.register(searchFilesTool);
    void sdk.tools.register(fetchUrlTool);
  },
};
