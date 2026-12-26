import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

import { getMobileSandboxManager } from '@/engine/sandbox/manager';
import type {
  SandboxManifest,
  SandboxPermission,
} from '@/engine/sandbox/types';
import { SqlitePluginPersistence } from '@/engine/plugins/persistence';
import { PluginKeyValueStorage } from '@/engine/plugins/storage';
import { seedPluginManifest } from '@/engine/plugins/manifest-seed';
import type {
  PluginImplementation,
  PluginManifest,
  PluginSdkToolContext,
} from '@/engine/plugins/types';
import {
  nativeHostTool,
  nativeOutputSchema,
  nativeTool,
  objectSchema,
  readBoolean,
  readNumber,
  readString,
  registerPluginTools,
} from '@/engine/plugins/native/helpers';

import { boundText, diffLines, htmlToText, parseFeed } from './webResearchText';

export const WEB_RESEARCH_PLUGIN_ID = 'orbit.builtin.web-research';

const DEFAULT_MAX_CHARS = 4_000;
const MAX_CHARS_LIMIT = 8_000;
const MAX_FEED_CHARS = 20_000;
const MAX_MONITOR_CHARS = 16_000;

export const webResearchManifest: PluginManifest = seedPluginManifest({
  pluginId: WEB_RESEARCH_PLUGIN_ID,
  name: 'ORBIT Web Research',
  version: '1.0.0',
  description:
    'Reads public HTTPS pages and feeds through the mediated Android sandbox, summarizes news feeds and compares monitored pages. No browser automation and no credentials.',
  category: 'tool',
  icon: 'globe-outline',
  minimumOrbitVersion: '1.0.0',
  platformSupport: ['android'],
  entryPoint: { kind: 'builtin', moduleId: 'orbit-native-web-research' },
  permissions: ['ai.invoke', 'network.access', 'storage.read', 'storage.write'],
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

type FetchedPage = {
  url: string;
  status: number;
  contentType: string;
  text: string;
  truncated: boolean;
};

async function fetchPage(
  requestedUrl: string,
  maxChars: number,
  context: PluginSdkToolContext,
  reason: string
): Promise<FetchedPage> {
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
    reason,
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
}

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

    return fetchPage(
      requestedUrl,
      maxChars,
      context,
      'Read one public HTTPS page for web research.'
    );
  },
});

const NEWS_DIGEST_OUTPUT_SCHEMA = nativeOutputSchema({
  url: { type: 'string' },
  title: { type: 'string' },
  count: { type: 'integer' },
  items: {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        link: { type: 'string' },
        publishedAt: { type: 'string' },
        summary: { type: 'string' },
      },
      required: ['title', 'link', 'publishedAt', 'summary'],
      additionalProperties: false,
    },
  },
});

const newsDigestTool = nativeHostTool('news_digest', {
  name: 'news_digest',
  description:
    'Fetch one RSS or Atom feed through the sandbox and return a bounded digest. An optional filter keeps only items whose title or summary contains it.',
  permissions: ['network.access'],
  parameters: objectSchema(
    {
      url: { type: 'string' },
      limit: { type: 'integer', minimum: 1, maximum: 20 },
      filter: { type: 'string' },
    },
    ['url']
  ),
  outputSchema: NEWS_DIGEST_OUTPUT_SCHEMA,
  async execute(args, context) {
    const url = readString(args, 'url', { required: true, maxLength: 2_048 })!;
    const limit = readNumber(args, 'limit', { min: 1, max: 20 }) ?? 5;
    const filter = readString(args, 'filter', { maxLength: 120 });
    const page = await fetchPage(
      url,
      MAX_FEED_CHARS,
      context,
      'Read one RSS or Atom feed for a news digest.'
    );
    const feed = parseFeed(page.text, { limit, filter });

    if (feed.items.length === 0) {
      throw new Error('No feed items matched.');
    }

    return {
      url: page.url,
      title: feed.title,
      count: feed.items.length,
      items: feed.items,
    };
  },
});

const PAGE_MONITOR_OUTPUT_SCHEMA = nativeOutputSchema({
  url: { type: 'string' },
  changed: { type: 'boolean' },
  baselineCreated: { type: 'boolean' },
  hash: { type: 'string' },
  previousHash: { type: ['string', 'null'] },
  added: { type: 'array', items: { type: 'string' } },
  removed: { type: 'array', items: { type: 'string' } },
  checkedAt: { type: 'integer' },
});

const pageMonitorTool = nativeTool('page_monitor', {
  name: 'page_monitor',
  description:
    'Fetch one HTTPS page, compare it with the last saved snapshot for that exact URL and report changed lines. The first call creates a baseline. Use reset to replace it. The page is read through the sandbox with a fresh URL-bound approval.',
  permissions: ['network.access', 'storage.read', 'storage.write'],
  parameters: objectSchema(
    {
      url: { type: 'string' },
      maxChars: { type: 'integer', minimum: 1_000, maximum: MAX_MONITOR_CHARS },
      reset: { type: 'boolean' },
    },
    ['url']
  ),
  outputSchema: PAGE_MONITOR_OUTPUT_SCHEMA,
  async execute(args, context) {
    const requestedUrl = readString(args, 'url', { required: true, maxLength: 2_048 })!;
    const maxChars =
      readNumber(args, 'maxChars', { min: 1_000, max: MAX_MONITOR_CHARS }) ??
      MAX_MONITOR_CHARS;
    const reset = readBoolean(args, 'reset', { defaultValue: false }) === true;
    const page = await fetchPage(
      requestedUrl,
      maxChars,
      context,
      'Read one HTTPS page to check whether it changed.'
    );
    const storage = new PluginKeyValueStorage(new SqlitePluginPersistence(context.db));
    const key = `page-monitor:${context.userId}:${bytesToHex(sha256(utf8ToBytes(page.url)))}`;
    const previous = (await storage.get(WEB_RESEARCH_PLUGIN_ID, key)) as {
      hash: string;
      text: string;
    } | null;
    const hash = bytesToHex(sha256(utf8ToBytes(page.text)));
    const checkedAt = Date.now();

    if (reset || !previous) {
      await storage.set(WEB_RESEARCH_PLUGIN_ID, key, { hash, text: page.text });

      return {
        url: page.url,
        changed: false,
        baselineCreated: true,
        hash,
        previousHash: previous?.hash ?? null,
        added: [],
        removed: [],
        checkedAt,
      };
    }

    const changed = previous.hash !== hash;
    const diff = changed ? diffLines(previous.text, page.text) : { added: [], removed: [] };

    if (changed) {
      await storage.set(WEB_RESEARCH_PLUGIN_ID, key, { hash, text: page.text });
    }

    return {
      url: page.url,
      changed,
      baselineCreated: false,
      hash,
      previousHash: previous.hash,
      added: diff.added,
      removed: diff.removed,
      checkedAt,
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
  async activate(sdk) {
    await registerPluginTools(sdk, [webFetchTool, newsDigestTool, pageMonitorTool]);
  },
};

export const WEB_RESEARCH_TOOL_NAMES = [
  'web_fetch',
  'news_digest',
  'page_monitor',
] as const;
