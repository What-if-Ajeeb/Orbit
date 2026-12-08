import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OllamaRequestError } from '@/engine/ai/ollama';
import { resolveLocalOllamaSettings } from '@/engine/ai/ollama-resolve';
import type { AiSettings } from '@/engine/ai/settings';

const mocks = vi.hoisted(() => ({
  listOllamaModels: vi.fn(),
  saveAiSettings: vi.fn(async (settings: unknown) => settings),
}));

vi.mock('@/engine/ai/ollama', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/ai/ollama')>();
  return { ...actual, listOllamaModels: mocks.listOllamaModels };
});

vi.mock('@/engine/ai/settings', () => ({
  saveAiSettings: mocks.saveAiSettings,
}));

const baseSettings: AiSettings = {
  provider: 'ollama',
  mode: 'local',
  baseUrl: 'http://127.0.0.1:11434',
  model: 'orbit-fast',
  apiKey: '',
};

beforeEach(() => {
  mocks.listOllamaModels.mockReset();
  mocks.saveAiSettings.mockClear();
});

describe('resolveLocalOllamaSettings', () => {
  it('matches a bare model name to the installed :latest tag', async () => {
    mocks.listOllamaModels.mockResolvedValue([
      { name: 'orbit-fast:latest' },
      { name: 'qwen2.5:0.5b' },
    ]);

    const result = await resolveLocalOllamaSettings(baseSettings);

    expect(result.model).toBe('orbit-fast:latest');
    expect(mocks.saveAiSettings).toHaveBeenCalledOnce();
    expect(mocks.saveAiSettings.mock.calls[0][0]).toMatchObject({
      model: 'orbit-fast:latest',
    });
  });

  it('does not persist an exact match', async () => {
    mocks.listOllamaModels.mockResolvedValue([{ name: 'orbit-fast' }]);

    const result = await resolveLocalOllamaSettings(baseSettings);

    expect(result).toBe(baseSettings);
    expect(mocks.saveAiSettings).not.toHaveBeenCalled();
  });

  it('falls back to the first installed model when the saved one is gone', async () => {
    mocks.listOllamaModels.mockResolvedValue([
      { name: 'qwen2.5:0.5b' },
      { name: 'llama3.2:latest' },
    ]);

    const result = await resolveLocalOllamaSettings(baseSettings);

    expect(result.model).toBe('qwen2.5:0.5b');
    expect(mocks.saveAiSettings).toHaveBeenCalledOnce();
  });

  it('can resolve without persisting', async () => {
    mocks.listOllamaModels.mockResolvedValue([{ name: 'qwen2.5:0.5b' }]);

    const result = await resolveLocalOllamaSettings(baseSettings, { persist: false });

    expect(result.model).toBe('qwen2.5:0.5b');
    expect(mocks.saveAiSettings).not.toHaveBeenCalled();
  });

  it('explains when Ollama has no installed models', async () => {
    mocks.listOllamaModels.mockResolvedValue([]);

    await expect(resolveLocalOllamaSettings(baseSettings)).rejects.toMatchObject({
      code: 'http',
      message: expect.stringContaining('no model is installed'),
    });
  });

  it('keeps a probe failure short and retryable', async () => {
    mocks.listOllamaModels.mockRejectedValue(
      new OllamaRequestError('Could not reach Ollama.', 'network', null, true)
    );

    await expect(resolveLocalOllamaSettings(baseSettings)).rejects.toMatchObject({
      code: 'network',
      retryable: true,
      message: expect.stringContaining('not reachable'),
    });
  });

  it('passes cancellation through instead of treating it as a network failure', async () => {
    mocks.listOllamaModels.mockRejectedValue(
      new OllamaRequestError('Ollama request cancelled.', 'cancelled')
    );

    await expect(resolveLocalOllamaSettings(baseSettings)).rejects.toMatchObject({
      code: 'cancelled',
    });
  });
});
