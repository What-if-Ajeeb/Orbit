import { toolFail, toolOk, type AgentTool } from '@/engine/ai/tool-registry';

import { stageSkillProposal } from '@/engine/skills/proposals';

export const SKILL_PROPOSE_TOOL_NAME = 'skill_propose';

/**
 * Lets the agent turn a proven workflow into a data-only skill proposal. The
 * tool never activates anything: it stages a disabled, integrity-checked
 * manifest that a human must approve in the Skills surface.
 */
export const SKILL_PROPOSE_TOOL: AgentTool = {
  meta: { source: 'builtin' },
  definition: {
    name: SKILL_PROPOSE_TOOL_NAME,
    description:
      'Propose a new declarative skill from a workflow that worked. The skill is staged for human review and cannot run until approved. Manifests contain only tool steps and JSON schemas; never code, shell, scripts, or executable content.',
    parameters: {
      type: 'object',
      properties: {
        manifest: {
          type: 'object',
          description:
            'A data-only skill manifest with schemaVersion 1, an id beginning with "skill_agent_", name, description, version, enabled true, autoLoad false, and 1-20 capabilities whose steps reference registered tools.',
        },
      },
      required: ['manifest'],
      additionalProperties: false,
    },
  },
  timeoutMs: 10_000,
  async execute(context, args) {
    const manifest = args.manifest;
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
      return { content: toolFail('manifest must be an object.'), trace: '' };
    }

    try {
      const staged = await stageSkillProposal(context.db, {
        manifest,
        userId: context.userId,
        agentId: context.agent?.id ?? 'master',
      });

      return {
        content: toolOk({
          skill_id: staged.proposal.skillId,
          version: staged.proposal.version,
          status: staged.duplicate ? 'already_proposed' : 'pending_approval',
          warnings: staged.proposal.warnings,
          message: staged.duplicate
            ? 'This exact proposal is already waiting for approval.'
            : 'The proposal is staged for review. It cannot run until a user approves it.',
        }),
        trace: staged.duplicate
          ? `Skill ${staged.proposal.skillId} was already proposed`
          : `Proposed skill ${staged.proposal.skillId}`,
      };
    } catch (error) {
      return {
        content: toolFail(
          error instanceof Error ? error.message : 'The skill proposal was rejected.'
        ),
        trace: '',
      };
    }
  },
};
