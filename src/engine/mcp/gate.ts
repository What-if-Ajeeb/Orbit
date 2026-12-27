export type McpToolGate = (serverId: string) => {
  allowed: boolean;
  pluginId: string;
  reason?: string;
};

let toolGate: McpToolGate | null = null;

/**
 * Installs the plugin-platform gate for MCP tool execution. When no gate is
 * installed (headless tests, early boot) tools behave as before.
 */
export function setMcpToolGate(gate: McpToolGate | null): void {
  toolGate = gate;
}

export function getMcpToolGate(): McpToolGate | null {
  return toolGate;
}

/** Blocks every MCP tool while the plugin platform is still loading. */
export function installFailClosedMcpGate(
  reason = 'The plugin platform is still starting.'
): void {
  const gate: McpToolGate = (serverId) => ({
    allowed: false,
    pluginId: serverId,
    reason,
  });
  toolGate = gate;
}
