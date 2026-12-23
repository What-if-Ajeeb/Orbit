import type { SQLiteDatabase } from 'expo-sqlite';

import { agentToolRegistry } from '@/engine/ai/tool-registry';
import type { AgentToolDescriptor, ToolExecution } from '@/engine/ai/tool-registry';
import { TASK_TOOLS } from '@/engine/ai/task-tools';
import { CALENDAR_TOOLS } from '@/engine/ai/calendar-tools';
import { ARTIFACT_TOOLS } from '@/engine/ai/artifact-tools';
import { FILE_SAFETY_TOOLS } from '@/engine/ai/file-safety-tools';
import { FOUNDATION_TOOLS } from '@/engine/ai/foundation-tools';
import type { LlmToolDefinition } from '@/engine/ai/types';
import type { AgentIdentity } from '@/engine/permissions/types';
import { COMPUTER_EXECUTE_TOOL } from '@/engine/permissions/computer-tool';
import { AGENT_ACTION_PROPOSE_TOOL } from '@/engine/ai/agent-action-tools';
import { MEMORY_TOOLS } from '@/engine/memory/tools';
import { CHANNELS_STATUS_TOOLS } from '@/engine/channels/status-tools';
import { CHANNEL_PEEK_TOOLS } from '@/engine/channels/peek-tools';
import { SKILL_PROPOSE_TOOL } from '@/engine/skills/propose-tool';
import { DELEGATE_TASK_TOOL } from '@/engine/subagents/delegate-tool';
import { APP_CONNECTOR_TOOLS } from '@/engine/app-connector/tools';
import '@/engine/ai/connections-tools';
import { buildDemandTools } from '@/engine/plugins/demand-tools';

// Built-in tool plugins. Orbit can add another capability by registering a new
// AgentTool here (or from an add-on module) without editing the agent loop.
for (const tool of [
  ...TASK_TOOLS,
  ...CALENDAR_TOOLS,
  ...ARTIFACT_TOOLS,
  ...FILE_SAFETY_TOOLS,
  ...FOUNDATION_TOOLS,
  COMPUTER_EXECUTE_TOOL,
  AGENT_ACTION_PROPOSE_TOOL,
  SKILL_PROPOSE_TOOL,
  DELEGATE_TASK_TOOL,
  ...MEMORY_TOOLS,
  ...CHANNELS_STATUS_TOOLS,
  ...CHANNEL_PEEK_TOOLS,
  ...APP_CONNECTOR_TOOLS,
  ...buildDemandTools(),
]) {
  if (!agentToolRegistry.get(tool.definition.name)) {
    agentToolRegistry.register(tool);
  }
}

export function listAgentTools(): LlmToolDefinition[] {
  return agentToolRegistry.definitions();
}

export function listAgentToolDescriptors(): AgentToolDescriptor[] {
  return agentToolRegistry.descriptors();
}

export async function executeTool(
  db: SQLiteDatabase,
  userId: number,
  name: string,
  rawArguments: string,
  conversationId?: number,
  signal?: AbortSignal,
  agent?: AgentIdentity
): Promise<ToolExecution> {
  return agentToolRegistry.execute(
    { db, userId, conversationId, signal, agent },
    name,
    rawArguments
  );
}

export { agentToolRegistry };
export type {
  AgentTool,
  AgentToolContext,
  AgentToolDescriptor,
  AgentToolProvenance,
  ToolExecution,
} from '@/engine/ai/tool-registry';
