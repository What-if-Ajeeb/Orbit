import { findOllamaModel, listOllamaModels, OllamaRequestError } from '@/engine/ai/ollama';
import { saveAiSettings, type AiSettings } from '@/engine/ai/settings';

/** Reachability probe — intentionally shorter than chat timeout. */
export const OLLAMA_RESOLVE_TIMEOUT_MS = 2_000;

/**
 * Ensures local Ollama settings have a concrete model name and that the
 * server is reachable.
 *
 * Fresh installs leave `model` empty so discovery owns the choice. Before the
 * first chat call we list installed models (2s timeout), pick one, and persist
 * it. If Ollama is offline this throws quickly instead of blocking on the chat
 * timeout so the Hermes system fallback can take over.
 */
export async function resolveLocalOllamaSettings(
  settings: AiSettings,
  options: { signal?: AbortSignal; persist?: boolean; timeoutMs?: number } = {}
): Promise<AiSettings> {
  if (settings.provider !== 'ollama') {
    return settings;
  }

  const timeoutMs = options.timeoutMs ?? OLLAMA_RESOLVE_TIMEOUT_MS;

  let models;
  try {
    models = await listOllamaModels(settings.baseUrl, {
      signal: options.signal,
      timeoutMs,
      retries: 0,
    });
  } catch (error) {
    if (error instanceof OllamaRequestError) {
      if (error.code === 'cancelled') throw error;
      throw new OllamaRequestError(
        'Ollama is not reachable on this device right now. Start Ollama (or pull a model), or use system task commands. Cloud API key is optional.',
        'network',
        null,
        true
      );
    }
    throw error;
  }

  if (models.length === 0) {
    throw new OllamaRequestError(
      'Ollama is running but no model is installed. Run `ollama pull <model>` on this device, then try again.',
      'http',
      404
    );
  }

  const preferred = settings.model.trim();
  const installed = findOllamaModel(models, preferred);

  if (installed && installed.name === preferred) {
    return settings;
  }

  // Prefer the previously saved model only when it is still installed. Use the
  // canonical `name:tag` from /api/tags so Settings and Ollama agree, then take
  // the first available model if the saved one is gone.
  const next: AiSettings = {
    ...settings,
    model: installed?.name ?? models[0].name,
  };

  if (options.persist !== false) {
    try {
      await saveAiSettings(next);
    } catch (error) {
      console.warn('Could not persist the discovered Ollama model.', error);
    }
  }

  return next;
}
