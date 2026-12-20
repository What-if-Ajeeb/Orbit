import type { LlmToolDefinition } from '@/engine/ai/types';

import type { SkillManifest } from './manifest';
import { declarativeSkillTool } from './skills';

const mockExecuteDeclarativeSkill = jest.fn();

const manifest: SkillManifest = {
  schemaVersion: 1,
  id: 'skill_test',
  name: 'Test Skill',
  description: 'Test',
  version: '1.0.0',
  enabled: true,
  autoLoad: false,
  capabilities: [
    {
      name: 'go',
      description: 'Go',
      inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      steps: [{ tool: 'demo' }],
    },
  ],
};
const capability = manifest.capabilities[0];
const definition: LlmToolDefinition = {
  name: 'skill_test_go',
  description: 'Go',
  parameters: capability.inputSchema,
};
const context = { db: {} as never, userId: 7, projectId: 'project', projectLabel: 'Project' };

describe('declarativeSkillTool', () => {
  it('executes through the registry instead of returning an inert error', async () => {
    mockExecuteDeclarativeSkill.mockResolvedValueOnce({
      success: true,
      output: { answer: 42 },
      error: undefined,
    });
    const tool = declarativeSkillTool(manifest, capability, definition, mockExecuteDeclarativeSkill);

    const result = await tool.execute(context, { q: 'hello' });

    expect(JSON.parse(result.content)).toEqual({ ok: true, answer: 42 });
    expect(result.trace).toContain('Test Skill');
    expect(mockExecuteDeclarativeSkill).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project',
        projectLabel: 'Project',
        userId: 7,
      }),
      'skill_test',
      'go',
      { q: 'hello' }
    );
  });

  it('returns a failure envelope with the executor error', async () => {
    mockExecuteDeclarativeSkill.mockResolvedValueOnce({
      success: false,
      output: {},
      error: 'denied',
    });
    const tool = declarativeSkillTool(manifest, capability, definition, mockExecuteDeclarativeSkill);

    const result = await tool.execute(context, {});

    expect(JSON.parse(result.content)).toEqual({ ok: false, error: 'denied' });
  });
});
