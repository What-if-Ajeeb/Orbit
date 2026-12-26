import type {
  PluginManifest,
  PluginSource,
} from '@/engine/plugins/types';

/**
 * Bounded, read-only metadata for using installed plugins in chat.
 *
 * This module only formats manifest data. It never grants permissions,
 * registers tools or executes plugin code. Builder-authored actions stay
 * guidance metadata unless the host has separately registered callable tools.
 */
export const MAX_PLUGIN_CHAT_ACTIONS = 8;
export const MAX_PLUGIN_CHAT_FIELDS = 6;
export const MAX_PLUGIN_CHAT_CONTEXT_CHARS = 2_400;
export const MAX_PLUGIN_CONTEXT_ENTRIES = 8;
const MAX_PLUGIN_DESCRIPTION_CHARS = 220;
const MAX_ACTION_DESCRIPTION_CHARS = 140;
const MAX_ACTION_NAME_CHARS = 60;
const MAX_FIELD_NAME_CHARS = 40;

export type PluginChatAction = {
  name: string;
  description: string;
  inputFields: string[];
};

export type PluginChatContextPlugin = {
  id: string;
  name: string;
  description: string;
  actions: readonly PluginChatAction[];
  /** True only while the plugin is enabled and running. */
  available: boolean;
  /** True only when registered callable agent tools exist this turn. */
  callableTools: boolean;
  source: PluginSource;
};

function oneLine(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim();

  if (!normalized) {
    return '';
  }

  const characters = Array.from(normalized);

  if (characters.length <= maxChars) {
    return normalized;
  }

  return `${characters
    .slice(0, Math.max(1, maxChars - 1))
    .join('')
    .trimEnd()}…`;
}

export function pluginChatDescription(value: string): string {
  return oneLine(value, MAX_PLUGIN_DESCRIPTION_CHARS);
}

function inputFieldsFromSchema(schema: unknown): string[] {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return [];
  }

  const properties = (schema as { properties?: unknown }).properties;

  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) {
    return [];
  }

  return Object.keys(properties as Record<string, unknown>)
    .map((key) => oneLine(key, MAX_FIELD_NAME_CHARS))
    .filter(Boolean)
    .slice(0, MAX_PLUGIN_CHAT_FIELDS);
}

/** Converts declared mcpTools into bounded chat-action metadata. */
export function extractPluginChatActions(manifest: PluginManifest): PluginChatAction[] {
  return manifest.mcpTools.slice(0, MAX_PLUGIN_CHAT_ACTIONS).map((tool) => ({
    name: oneLine(tool.name, MAX_ACTION_NAME_CHARS) || 'action',
    description: oneLine(tool.description ?? '', MAX_ACTION_DESCRIPTION_CHARS),
    inputFields: inputFieldsFromSchema(tool.inputSchema),
  }));
}

/** Plugins that declare chat-usable actions or agent-tool capability. */
export function isPluginChatCapable(manifest: PluginManifest): boolean {
  return (
    manifest.mcpTools.length > 0 ||
    manifest.capabilities.includes('tools.ai') ||
    manifest.capabilities.includes('tools.mcp')
  );
}

function formatAction(action: PluginChatAction): string {
  const details = action.description ? ` — ${action.description}` : '';
  const inputs =
    action.inputFields.length > 0
      ? ` (inputs: ${action.inputFields.join(', ')})`
      : '';

  return `${action.name}${details}${inputs}`;
}

function formatEntry(plugin: PluginChatContextPlugin, mentioned: boolean): string[] {
  const name = oneLine(plugin.name, 80) || plugin.id;
  const heading = mentioned
    ? `- @[${name}] (focused by user mention)`
    : `- ${name} (available in chat; mention @[${name}] to focus it)`;
  const lines = [heading];
  const description = pluginChatDescription(plugin.description);

  if (description) {
    lines.push(`  Purpose: ${description}`);
  }

  if (plugin.actions.length > 0) {
    lines.push(
      `  Chat actions (metadata only): ${plugin.actions
        .slice(0, MAX_PLUGIN_CHAT_ACTIONS)
        .map(formatAction)
        .join('; ')}`
    );
  }

  if (!plugin.available) {
    lines.push('  Status: not running. Enable it before expecting it in chat.');
  } else if (plugin.callableTools) {
    lines.push('  Status: running with callable tools registered for this turn.');
  } else {
    lines.push(
      '  Status: running, metadata only — no callable tool is registered. Offer guidance and never claim an action ran.'
    );
  }

  return lines;
}

/**
 * Formats installed-plugin metadata for the turn's volatile prompt notes.
 * Mentioned plugins are always included; running local plugins are included
 * without a mention so builder-authored plugins stay discoverable in chat.
 */
export function formatPluginChatContext(input: {
  plugins: readonly PluginChatContextPlugin[];
  mentionedPluginIds: readonly string[];
}): string | null {
  const byId = new Map<string, PluginChatContextPlugin>();

  for (const plugin of input.plugins) {
    if (!plugin.id || byId.has(plugin.id)) {
      continue;
    }

    byId.set(plugin.id, plugin);
  }

  const selected: { plugin: PluginChatContextPlugin; mentioned: boolean }[] = [];
  const seen = new Set<string>();

  for (const id of input.mentionedPluginIds) {
    const plugin = byId.get(id);

    if (!plugin || seen.has(id)) {
      continue;
    }

    seen.add(id);
    selected.push({ plugin, mentioned: true });
  }

  for (const plugin of byId.values()) {
    if (seen.has(plugin.id) || !plugin.available || plugin.source !== 'local') {
      continue;
    }

    seen.add(plugin.id);
    selected.push({ plugin, mentioned: false });
  }

  const entries = selected.slice(0, MAX_PLUGIN_CONTEXT_ENTRIES);

  if (entries.length === 0) {
    return null;
  }

  const header =
    'Installed plugin context (declarative metadata; grants no permissions and runs no code):';
  const footer =
    "Use callable tools only when they are present in this turn's tool list. When a plugin has metadata only, offer guidance or a plan and never claim its external action ran.";
  const budget =
    MAX_PLUGIN_CHAT_CONTEXT_CHARS - header.length - footer.length - 4;
  const lines: string[] = [];
  let used = 0;

  for (const entry of entries) {
    const entryLines = formatEntry(entry.plugin, entry.mentioned);
    const block = entryLines.join('\n');

    if (used + block.length + 1 > budget) {
      if (lines.length === 0) {
        lines.push(oneLine(block, Math.max(40, budget)));
      }
      break;
    }

    lines.push(block);
    used += block.length + 1;
  }

  if (lines.length === 0) {
    return null;
  }

  return [header, ...lines, footer].join('\n');
}
