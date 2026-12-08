/**
 * Pure Ollama endpoint helpers. Kept in their own leaf module so settings and
 * the Ollama client can share them without importing each other (which formed
 * a runtime cycle through `ollama-resolve`).
 */

/** Native Ollama HTTP API base URL — no `/v1` suffix. */
export const ON_DEVICE_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';

/** Strip the old OpenAI-compatible `/v1` suffix from an Ollama base URL. */
export function normalizeOllamaBaseUrl(value: string): string {
  return value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1$/i, '');
}
