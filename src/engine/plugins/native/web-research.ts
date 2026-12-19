import { getMobileSandboxManager } from '@/engine/sandbox/manager';
import type {
  SandboxManifest,
  SandboxPermission,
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

import { boundText, htmlToText } from './webResearchText';

export const WEB_RESEARCH_PLUGIN_ID = 'orbit.builtin.web-research';

const DEFAULT_MAX_CHARS = 4_000;
const MAX_CHARS_LIMIT = 8_000;

export const webResearchManifest: PluginManifest = seedPluginManifest({
  pluginId: WEB_RESEARCH_PLUGIN_ID,
  name: 'ORBIT Web Research',
  version: '1.0.0',
  description:
    'Reads one public HTTPS page as clean text through the mediated Android sandbox. No browser automation, no credentials and no private addresses.',
  category: 'tool',
  icon: 'globe-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-web-research' },
  permissions: ['network.access'],
  capabilities: ['tools.ai'],
  dependencies: [{ pluginId: 'orbit.core.tools', version: '^1.0.0' }],
  lifecycleHooks: ['onStart', 'onStop', 'onError'],
  dataSchemaVersion: 1,
});

const webResearchPolicyManifest: SandboxManifest = {
  pluginId: webResearchManifest.pluginId,
  version: webResearchManifest.version,
  permissions: ['network.access'],
  capabilities: webResearchManifest.capabilities,
};

const WEB_FETCH_OUTPUT_SCHEMA = nativeOutputSchema({
  url: { type: 'string' },
  status: { type: 'integer' },
  contentType: { type: 'string' },
  text: { type: 'string' },
  truncated: { type: 'boolean' },
});

const webFetchTool = nativeHostTool('web_fetch', {
  name: 'web_fetch',
  description:
    'Fetch one HTTPS URL as clean text after a fresh approval bound to the exact URL. Android only; credentials, cookies and private addresses are rejected by the sandbox, and the source URL is returned with the text.',
  permissions: ['network.access'],
  parameters: objectSchema(
    {
      url: { type: 'string' },
      maxChars: { type: 'integer', minimum: 500, maximum: MAX_CHARS_LIMIT },
    },
    ['url']
  ),
  outputSchema: WEB_FETCH_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedUrl = readString(args, 'url', { required: true, maxLength: 2_048 })!;
    const maxChars =
      readNumber(args, 'maxChars', { min: 500, max: MAX_CHARS_LIMIT }) ?? DEFAULT_MAX_CHARS;
    const manager = getMobileSandboxManager();
    await manager.initialize();

    const report = await manager.validateNetwork(requestedUrl);

    if (!report.ok || !report.normalizedUrl) {
      throw new Error(report.errors.join(' ') || 'The sandbox URL is invalid.');
    }

    const url = report.normalizedUrl;
    const approval = await manager.requestOperationApproval({
      pluginId: WEB_RESEARCH_PLUGIN_ID,
      pluginName: webResearchManifest.name,
      trustLevel: 'official',
      permission: 'network.access',
      resource: url,
      reason: 'Read one public HTTPS page for web research.',
    });
    const grantedPermissions = (context.grantedPermissions ?? []).filter(
      (permission): permission is SandboxPermission => permission === 'network.access'
    );
    const result = await manager.fetchUrl({
      pluginId: WEB_RESEARCH_PLUGIN_ID,
      manifest: webResearchPolicyManifest,
      url,
      method: 'GET',
      grantedPermissions,
      approval,
    });
    const contentType =
      Object.entries(result.headers ?? {}).find(
        ([name]) => name.toLowerCase() === 'content-type'
      )?.[1] ?? 'text/plain';
    const raw = result.body ?? '';
    const text = /html/i.test(contentType) ? htmlToText(raw) : raw;
    const bounded = boundText(text, maxChars);

    return {
      url: result.url ?? url,
      status: result.status ?? 0,
      contentType,
      text: bounded.text,
      truncated: bounded.truncated,
    };
  },
});

export const webResearchImplementation: PluginImplementation = {
  hooks: {
    onStart() {
      console.log('[plugin:orbit.builtin.web-research] web research started');
    },
    onStop() {
      console.log('[plugin:orbit.builtin.web-research] web research stopped');
    },
    onError() {
      console.warn('[plugin:orbit.builtin.web-research] web research reported an error');
    },
  },
  activate(sdk) {
    void sdk.tools.register(webFetchTool);
  },
};

export const WEB_RESEARCH_TOOL_NAMES = ['web_fetch'] as const;
