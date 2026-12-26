import { userContentWithAttachmentFallback } from '@/engine/ai/attachment-content';
import type { LlmAttachment, LlmMessage, LlmToolDefinition } from '@/engine/ai/types';
import type { RuntimeHistoryItem } from '@/engine/agent-runtime/types';
import { pluginToolNamespace } from '@/engine/plugins/tools';

/**
 * Build the provider-local transcript. Pure: no model call, no tool execution.
 * Mirrors Hermes' `turn_request_assembly` boundary without copying its
 * provider-specific prompt-cache machinery.
 */
export function assembleTurnMessages(input: {
  system: string;
  history: RuntimeHistoryItem[];
  maxMessages?: number;
}): LlmMessage[] {
  const maxMessages = input.maxMessages ?? 20;

  return [
    { role: 'system', content: input.system },
    ...input.history.slice(-maxMessages).map((item): LlmMessage => {
      if (item.role !== 'user') {
        // Providers read `toolCalls.length` for assistant messages; an omitted
        // field would crash serialization even when there are no tool calls.
        return { role: 'assistant', content: item.content, toolCalls: [] };
      }

      const attachments: LlmAttachment[] =
        item.attachments && item.attachments.length > 0 ? item.attachments : [];

      return {
        role: 'user',
        content: userContentWithAttachmentFallback(item.content, attachments),
        ...(attachments.length > 0 ? { attachments } : {}),
      };
    }),
  ];
}

/**
 * Tools every scoped turn may keep when the user asks for one plugin (a
 * bound channel or an explicit `@` mention). The list is matched against the
 * live registry at assembly time: names that do not exist this turn (for
 * example `ask_user`) are simply ignored, never required. `calendar_*` tools
 * are core by prefix so future calendar tools join without another constant
 * change.
 */
export const TURN_CORE_TOOL_NAMES = [
  'create_task',
  'list_tasks',
  'complete_task',
  'update_task',
  'delete_task',
  'channels_status',
  'artifact_create',
  'artifact_update',
  'artifact_edit',
  'artifact_read',
  'artifact_append',
  'artifact_list',
  'calendar_search',
  'calendar_create',
  'calendar_update',
  'calendar_delete',
  'ask_user',
] as const;

const TURN_CORE_TOOL_NAME_SET: ReadonlySet<string> = new Set(
  TURN_CORE_TOOL_NAMES
);

export function isTurnCoreTool(name: string): boolean {
  return TURN_CORE_TOOL_NAME_SET.has(name) || name.startsWith('calendar_');
}

export function isBoundPluginTool(name: string, pluginId: string): boolean {
  return name.startsWith(pluginToolNamespace(pluginId));
}

/**
 * Only mentioned plugins with registered callable tools may narrow a turn's
 * tool list. Metadata-only (for example builder) plugins stay prompt context
 * so mentioning them never hides the normal agent tools.
 */
export function scopedMentionedPluginIds(
  mentioned: readonly { id: string; callable?: boolean }[] | undefined
): string[] {
  return (mentioned ?? [])
    .filter((plugin) => plugin.callable !== false && plugin.id.trim().length > 0)
    .map((plugin) => plugin.id);
}

/**
 * Apply session grants, agent access, and the web-search kill switch to the
 * available tool definitions. Pure filter; registration stays in the caller.
 *
 * `allowedTool` is the permission gate (registry presence, agent allowlist
 * and explicit grants): scoping never bypasses it. `selectedTool` is the
 * optional per-turn selection layer; scoped plugin tools bypass selection
 * (but not the permission gate) so they are always present when allowed.
 *
 * An explicit mention wins over channel scope for that turn: only the
 * mentioned plugins' tools and the core set survive. A bound channel without
 * mentions keeps its own scope. Strict channel mode drops everything outside
 * the bound plugin and core set.
 */
export function assembleTurnTools(input: {
  tools: LlmToolDefinition[];
  allowedTool?: (name: string) => boolean;
  selectedTool?: (name: string) => boolean;
  webSearchDisabled?: boolean;
  webSearchToolName?: string;
  channelPluginId?: string | null;
  onlyBoundPluginTools?: boolean;
  mentionedPluginIds?: readonly string[];
}): LlmToolDefinition[] {
  const namespace = input.channelPluginId
    ? pluginToolNamespace(input.channelPluginId)
    : null;
  const mentionNamespaces = (input.mentionedPluginIds ?? [])
    .filter((pluginId) => pluginId.trim().length > 0)
    .map((pluginId) => pluginToolNamespace(pluginId));

  return input.tools.filter((tool) => {
    if (input.webSearchDisabled && tool.name === input.webSearchToolName) return false;
    if (input.allowedTool && !input.allowedTool(tool.name)) return false;

    if (mentionNamespaces.length > 0) {
      return (
        isTurnCoreTool(tool.name) ||
        mentionNamespaces.some((mentioned) => tool.name.startsWith(mentioned))
      );
    }

    if (!namespace) {
      return !input.selectedTool || input.selectedTool(tool.name);
    }

    const bound = tool.name.startsWith(namespace);

    if (input.onlyBoundPluginTools) {
      return bound || isTurnCoreTool(tool.name);
    }

    return !input.selectedTool || input.selectedTool(tool.name) || bound;
  });
}
