import { userContentWithAttachmentFallback } from '../ai/attachment-content';
import type { LlmAttachment, LlmMessage, LlmToolDefinition } from '../ai/types';
import type { RuntimeHistoryItem } from '../agent-runtime/types';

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
 * Apply session grants, agent access, and the web-search kill switch to the
 * available tool definitions. Pure filter; registration stays in the caller.
 */
export function assembleTurnTools(input: {
  tools: LlmToolDefinition[];
  allowedTool?: (name: string) => boolean;
  webSearchDisabled?: boolean;
  webSearchToolName?: string;
}): LlmToolDefinition[] {
  return input.tools.filter((tool) => {
    if (input.allowedTool && !input.allowedTool(tool.name)) return false;
    if (input.webSearchDisabled && tool.name === input.webSearchToolName) return false;
    return true;
  });
}
