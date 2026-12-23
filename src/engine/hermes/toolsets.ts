import type { AgentConfig } from '@/engine/agent-runtime/agent-settings';
import { filterAllowedTools } from '@/engine/agent-runtime/agent-settings';
import { listAgentTools } from '@/engine/ai/tools';
import { hasActiveGrant } from '@/engine/agent-runtime/grants';
import type { CapabilityGrant } from '@/engine/agent-runtime/types';

import type { ToolsetDescriptor } from '@/engine/hermes/types';

/**
 * Hermes-style toolsets over ORBIT's single canonical tool registry. A toolset
 * is a read-only grouping: it never registers, enables, or invokes a tool.
 */
const TOOLSET_RULES: { id: string; label: string; pattern: RegExp }[] = [
  { id: 'tasks', label: 'Tasks and reminders', pattern: /^(?:create|list|complete|delete|update)_task|^schedule_|^task_wait$/ },
  { id: 'channels', label: 'Channels', pattern: /^channels_/ },
  { id: 'memory', label: 'Memory', pattern: /^memory_/ },
  { id: 'web', label: 'Web', pattern: /^(?:web_|search_web)|search_web$|^plugin__orbit_builtin_web_research__/ },
  { id: 'mcp', label: 'Connected MCP servers', pattern: /^mcp__/ },
  {
    id: 'data',
    label: 'Data transforms',
    pattern: /^plugin__orbit_builtin_data_toolkit__/,
  },
  { id: 'briefings', label: 'Briefings', pattern: /^plugin__orbit_builtin_briefings__/ },
  { id: 'scheduler', label: 'Scheduler', pattern: /^plugin__orbit_builtin_scheduler_plus__/ },
  { id: 'mail', label: 'Mail', pattern: /^plugin__orbit_builtin_mail_assistant__/ },
  {
    id: 'plugins',
    label: 'Plugins and onboarding',
    pattern: /^orbit_plugin_|^plugin__(?!orbit_builtin_data_toolkit__)/,
  },
  { id: 'skills', label: 'Declarative skills', pattern: /^skill_/ },
  { id: 'apps', label: 'Installed apps', pattern: /^app_/ },
  { id: 'artifacts', label: 'Artifacts', pattern: /^artifact_/ },
  { id: 'files', label: 'Files and sandbox reads', pattern: /^fs__|^sandbox_(?:read|write|list|stat|search)_files?|^sandbox_file_(?:convert|patch)|^read_file|^search_files/ },
  { id: 'network', label: 'Mediated network fetches', pattern: /^sandbox_fetch_url$/ },
  {
    id: 'safety',
    label: 'Content safety',
    pattern: /^(?:untrusted_content_check|sensitive_check|outbound_hold)$/,
  },
  { id: 'interaction', label: 'User interaction', pattern: /^ask_user$/ },
];

export function buildToolsets(input: {
  agentConfig?: AgentConfig;
  grants?: CapabilityGrant[];
  toolNames?: string[];
} = {}): ToolsetDescriptor[] {
  const registered = input.toolNames ?? listAgentTools().map((tool) => tool.name);
  const allowed = input.agentConfig
    ? filterAllowedTools(registered.map((name) => ({ name })), input.agentConfig).map((tool) => tool.name)
    : registered;
  const grants = input.grants;
  const available = grants
    ? allowed.filter((name) => hasActiveGrant(grants, name))
    : allowed;

  const descriptors = TOOLSET_RULES.map((rule) => ({
    id: rule.id,
    label: rule.label,
    tools: registered.filter((name) => rule.pattern.test(name)),
    available: available.filter((name) => rule.pattern.test(name)),
  })).filter((descriptor) => descriptor.tools.length > 0);

  const claimed = new Set(descriptors.flatMap((descriptor) => descriptor.tools));
  const otherTools = registered.filter((name) => !claimed.has(name));
  if (otherTools.length > 0) {
    descriptors.push({
      id: 'other',
      label: 'Other built-in tools',
      tools: otherTools,
      available: available.filter((name) => otherTools.includes(name)),
    });
  }

  return descriptors;
}

export function availableToolNames(toolsets: ToolsetDescriptor[]): Set<string> {
  return new Set(toolsets.flatMap((descriptor) => descriptor.available));
}
