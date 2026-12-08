import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  applyConnectionMode,
  applyProviderPreset,
  isAiConfigured,
  isLoopbackBaseUrl,
  loadAiSettings,
  onDeviceOllamaSettings,
  PROVIDER_PRESETS,
  saveAiSettings,
  setArtifactCdnjsAllowed,
  type AiSettings,
} from '@/engine/ai/settings';

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => undefined),
  deleteItemAsync: vi.fn(async () => undefined),
}));

type MemoryStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

function memoryStorage(): MemoryStorage {
  const values = new Map<string, string>();

  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

function setWebStorage(storage: MemoryStorage): void {
  (globalThis as { localStorage?: MemoryStorage }).localStorage = storage;
}

describe('AI settings', () => {
  beforeEach(() => {
    setWebStorage(memoryStorage());
  });

  it('defaults fresh installs to native Ollama without inventing a model', async () => {
    const settings = await loadAiSettings();

    expect(settings).toEqual(onDeviceOllamaSettings());
    expect(settings.provider).toBe('ollama');
    expect(settings.mode).toBe('local');
    expect(settings.baseUrl).toBe('http://127.0.0.1:11434');
    expect(settings.model).toBe('');
    expect(settings.apiKey).toBe('');
    expect(settings.artifactCdnjsAllowed).toBe(false);
    // System-first: a local URL alone is enough; model is discovered later.
    expect(isAiConfigured(settings)).toBe(true);
  });

  it('treats cloud providers without a key as unconfigured', () => {
    expect(
      isAiConfigured({
        provider: 'openai',
        mode: 'cloud',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4.1-mini',
        apiKey: '',
      })
    ).toBe(false);
  });

  it('uses the native adapter for the Ollama preset', () => {
    const preset = PROVIDER_PRESETS.ollama;
    const defaults = onDeviceOllamaSettings();

    expect(preset.adapterId).toBe('ollama-native');
    expect(preset.baseUrl).toBe(defaults.baseUrl);
    expect(preset.model).toBe('');
    expect(preset.requiresApiKey).toBe(false);
  });

  it('migrates the old /v1 Ollama URL to the native API', async () => {
    const saved = await saveAiSettings({
      provider: 'ollama',
      mode: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'discovered-model',
      apiKey: '',
    });

    expect(saved.baseUrl).toBe('http://127.0.0.1:11434');
    expect((await loadAiSettings()).baseUrl).toBe('http://127.0.0.1:11434');
  });

  it('persists the Web Search opt-out with the chat settings', async () => {
    const saved = await saveAiSettings({
      provider: 'ollama',
      mode: 'local',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'local-model',
      apiKey: '',
      webSearch: false,
    });

    expect(saved.webSearch).toBe(false);
    expect((await loadAiSettings()).webSearch).toBe(false);
  });

  it('persists custom settings and can switch back to Ollama', async () => {
    const saved = await saveAiSettings({
      provider: 'openai',
      mode: 'cloud',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1-mini',
      apiKey: 'sk-test',
    });
    expect((await loadAiSettings()).apiKey).toBe(saved.apiKey);

    const local = await saveAiSettings(applyConnectionMode(saved, 'local'));
    expect(local.provider).toBe('ollama');
    expect(local.baseUrl).toBe('http://127.0.0.1:11434');
    expect(local.model).toBe('');
  });

  it('keeps a selected Ollama model when reconnecting on-device', () => {
    expect(onDeviceOllamaSettings('orbit-fast').model).toBe('orbit-fast');
    expect(onDeviceOllamaSettings('  ').model).toBe('');
  });

  it('requires a model for non-Ollama local servers', () => {
    expect(
      isAiConfigured({
        provider: 'custom',
        mode: 'local',
        baseUrl: 'http://127.0.0.1:1234/v1',
        model: '',
        apiKey: '',
      })
    ).toBe(false);

    expect(
      isAiConfigured({
        provider: 'custom',
        mode: 'local',
        baseUrl: 'http://127.0.0.1:1234/v1',
        model: 'local-model',
        apiKey: '',
      })
    ).toBe(true);
  });

  it('rejects plain HTTP outside loopback because Android blocks it', () => {
    expect(isLoopbackBaseUrl('http://127.0.0.1:11434')).toBe(true);
    expect(isLoopbackBaseUrl('http://user:pass@localhost:11434/v1')).toBe(true);
    expect(isLoopbackBaseUrl('http://[::1]:11434')).toBe(true);
    expect(isLoopbackBaseUrl('http://192.168.1.10:11434')).toBe(false);

    expect(
      isAiConfigured({
        provider: 'custom',
        mode: 'local',
        baseUrl: 'http://192.168.1.10:1234/v1',
        model: 'local-model',
        apiKey: '',
      })
    ).toBe(false);

    expect(
      isAiConfigured({
        provider: 'custom',
        mode: 'local',
        baseUrl: 'https://192.168.1.10:8443/v1',
        model: 'local-model',
        apiKey: '',
      })
    ).toBe(true);
  });

  it('preserves custom endpoint details when only the mode changes', () => {
    const local: AiSettings = {
      provider: 'custom',
      mode: 'local',
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'lm-studio-model',
      apiKey: '',
    };

    expect(applyConnectionMode(local, 'cloud')).toMatchObject({
      provider: 'custom',
      mode: 'cloud',
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'lm-studio-model',
    });
    expect(applyProviderPreset(local, 'custom')).toBe(local);
  });

  it('migrates retired preset defaults on load', async () => {
    const anthropic = await saveAiSettings({
      provider: 'anthropic',
      mode: 'cloud',
      baseUrl: 'https://api.anthropic.com/v1',
      model: 'claude-3-5-sonnet-20241022',
      apiKey: 'sk-ant-test',
    });
    expect(anthropic.model).toBe(PROVIDER_PRESETS.anthropic.model);

    const gemini = await saveAiSettings({
      provider: 'gemini',
      mode: 'cloud',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash',
      apiKey: 'test-key',
    });
    expect(gemini.model).toBe(PROVIDER_PRESETS.gemini.model);

    const huggingFace = await saveAiSettings({
      provider: 'huggingface',
      mode: 'cloud',
      baseUrl: 'https://api-inference.huggingface.co/v1/',
      model: 'deepseek-ai/DeepSeek-V4.1-Flash',
      apiKey: 'hf_test',
    });
    expect(huggingFace.baseUrl).toBe(PROVIDER_PRESETS.huggingface.baseUrl);
  });

  it('keeps artifact CDN scripts off until explicitly enabled', async () => {
    const legacy = await saveAiSettings({
      provider: 'ollama',
      mode: 'local',
      baseUrl: 'http://127.0.0.1:11434',
      model: 'local-model',
      apiKey: '',
    });
    expect(legacy.artifactCdnjsAllowed).toBe(false);

    const enabled = await setArtifactCdnjsAllowed(true);
    expect(enabled.artifactCdnjsAllowed).toBe(true);
    expect((await loadAiSettings()).artifactCdnjsAllowed).toBe(true);

    const disabled = await setArtifactCdnjsAllowed(false);
    expect(disabled.artifactCdnjsAllowed).toBe(false);
    expect((await loadAiSettings()).artifactCdnjsAllowed).toBe(false);
  });
});
