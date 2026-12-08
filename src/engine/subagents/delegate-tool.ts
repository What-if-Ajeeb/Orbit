import { toolFail, toolOk, type AgentTool } from '@/engine/ai/tool-registry';

export const DELEGATE_TASK_TOOL_NAME = 'delegate_task';

const MAX_INSTRUCTION_CHARS = 4_000;
const MAX_REQUESTED_TOOLS = 8;

export type DelegateTaskArgs = {
  subagentId: string;
  instruction: string;
  requestedTools: string[];
};

function asText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/**
 * Validates the model-facing shape before any subagent or grant is created.
 * The child can never widen its own access: requested tools must also be
 * declared by the subagent row, and the runtime clamps them again.
 */
export function parseDelegateTaskArgs(
  args: Record<string, unknown>
): DelegateTaskArgs | { error: string } {
  const subagentId = asText(args.subagent_id, 120);
  const instruction = asText(args.instruction, MAX_INSTRUCTION_CHARS);

  if (!subagentId) return { error: 'subagent_id is required.' };
  if (!instruction) return { error: 'instruction is required.' };

  const rawTools = args.requested_tools;
  if (!Array.isArray(rawTools) || rawTools.length === 0) {
    return { error: 'requested_tools must contain at least one explicit tool name.' };
  }
  if (rawTools.length > MAX_REQUESTED_TOOLS) {
    return { error: `requested_tools cannot contain more than ${MAX_REQUESTED_TOOLS} tools.` };
  }

  const requestedTools: string[] = [];
  for (const [index, value] of rawTools.entries()) {
    const name = asText(value, 120);
    if (!name || !/^[a-zA-Z0-9_.-]+$/.test(name)) {
      return { error: `requested_tools[${index}] is not a valid tool name.` };
    }
    requestedTools.push(name);
  }
  if (new Set(requestedTools).size !== requestedTools.length) {
    return { error: 'requested_tools cannot contain duplicates.' };
  }

  return { subagentId, instruction, requestedTools };
}

async function userNameFor(
  context: Parameters<AgentTool['execute']>[0]
): Promise<string> {
  try {
    const row = await context.db.getFirstAsync<{ name: string }>(
      'SELECT name FROM users WHERE id = ?',
      context.userId
    );
    return row?.name?.trim() || 'Orbit user';
  } catch {
    return 'Orbit user';
  }
}

/**
 * Model-facing delegation. This is intentionally a thin adapter over the
 * existing subagent runtime: identity, grants, depth, budget, verification and
 * revocation all stay in one place. Delegation is disabled for subagent
 * identities so a child cannot silently spawn grandchildren.
 */
export const DELEGATE_TASK_TOOL: AgentTool = {
  meta: { source: 'builtin' },
  definition: {
    name: DELEGATE_TASK_TOOL_NAME,
    description:
      'Run a bounded task in a separate subagent with only the requested tools. Use for independent work that can be verified on its own. The child has no access to this conversation history; put every required detail in instruction.',
    parameters: {
      type: 'object',
      properties: {
        subagent_id: {
          type: 'string',
          description: 'Configured subagent id from the subagent list.',
        },
        instruction: {
          type: 'string',
          maxLength: MAX_INSTRUCTION_CHARS,
          description: 'Self-contained task. The child cannot see the parent chat.',
        },
        requested_tools: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: MAX_REQUESTED_TOOLS,
          description: 'Explicit tools the child may use; must be declared by the subagent.',
        },
      },
      required: ['subagent_id', 'instruction', 'requested_tools'],
      additionalProperties: false,
    },
  },
  timeoutMs: 150_000,
  async execute(context, args) {
    const parsed = parseDelegateTaskArgs(args);
    if ('error' in parsed) return { content: toolFail(parsed.error), trace: '' };

    if (context.agent?.id.startsWith('subagent_')) {
      return {
        content: toolFail('A subagent cannot delegate another subagent.'),
        trace: '',
      };
    }

    try {
      const userName = await userNameFor(context);
      // Loaded lazily: the runtime imports the central agent loop, and a static
      // import here would create a module cycle through the tool registry.
      const { runSubagentTask } = await import('@/engine/subagents/runtime');
      const result = await runSubagentTask(context.db, {
        userId: context.userId,
        userName,
        subagentId: parsed.subagentId,
        instruction: parsed.instruction,
        requestedTools: parsed.requestedTools,
        ...(context.conversationId !== undefined
          ? { conversationId: context.conversationId }
          : {}),
        ...(context.signal ? { signal: context.signal } : {}),
        budget: {
          maxWallMs: 120_000,
          maxToolCalls: 8,
          maxSubagentDepth: 0,
        },
      });

      const verified = result.verification.verified === true;
      return {
        content: toolOk({
          task_id: result.agentTaskId,
          subagent_task_id: result.subagentTaskId,
          status: result.status,
          verified,
          reply: result.reply.slice(0, MAX_INSTRUCTION_CHARS),
          traces: result.traces.slice(0, 10),
          ...(verified
            ? {}
            : { warning: 'The child did not return a verified completion. Review before relying on it.' }),
        }),
        trace: `Delegated to ${parsed.subagentId}${verified ? '' : ' (unverified)'}`,
      };
    } catch (error) {
      return {
        content: toolFail(
          error instanceof Error ? error.message : 'The delegated task could not be started.'
        ),
        trace: '',
      };
    }
  },
};
