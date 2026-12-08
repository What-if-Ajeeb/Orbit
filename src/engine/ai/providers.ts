import { buildAttachmentText, safeImageAttachments } from '@/engine/ai/attachment-content';
import { ollamaChat } from '@/engine/ai/ollama';
import {
  aiProviderRegistry,
  type AiProviderAdapter,
  type CompletionOptions,
} from '@/engine/ai/provider-registry';
import { isAiConfigured, PROVIDER_PRESETS, type AiSettings } from '@/engine/ai/settings';
import type { LlmMessage, LlmToolDefinition, LlmToolCall, LlmTurn } from '@/engine/ai/types';

const REQUEST_TIMEOUT_MS = 45_000;

export class AiError extends Error {
  status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'AiError';
    this.status = status;
  }
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function buildUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

function friendlyError(status: number, rawMessage: string): string {
  const detail = rawMessage.trim().slice(0, 240);

  if (status === 400) {
    return detail ? `The provider rejected the request: ${detail}` : 'The provider rejected the request.';
  }

  if (status === 401 || status === 403) {
    return 'API key is invalid or missing. Check Settings → AI.';
  }

  if (status === 404) {
    return 'Model or endpoint not found. Check the model name and base URL in Settings → AI.';
  }

  if (status === 429) {
    return 'Rate limit reached. Wait a moment and try again.';
  }

  if (status >= 500) {
    return 'The AI provider is having trouble right now. Try again shortly.';
  }

  return detail || `The AI request failed (HTTP ${status}).`;
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  externalSignal?: AbortSignal
): Promise<JsonRecord> {
  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const onAbort = () => {
    cancelled = true;
    controller.abort();
  };

  if (externalSignal?.aborted) {
    cancelled = true;
    controller.abort();
  } else {
    externalSignal?.addEventListener('abort', onAbort, { once: true });
  }

  let response: Response;

  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (cancelled) {
      throw new AiError('AI request cancelled.');
    }

    if (timedOut || (error instanceof Error && error.name === 'AbortError')) {
      throw new AiError('The request timed out. Check your connection and try again.');
    }

    throw new AiError('Could not reach the AI provider. Check your internet connection.');
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onAbort);
  }

  const raw = await response.text();
  let data: JsonRecord | null = null;

  try {
    data = raw ? (JSON.parse(raw) as JsonRecord) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    const errorObject = asRecord(data?.error);
    const message =
      asString(errorObject?.message) || asString(data?.message) || raw || `HTTP ${response.status}`;
    throw new AiError(friendlyError(response.status, message), response.status);
  }

  if (!data) {
    throw new AiError('The AI provider returned an empty response.');
  }

  return data;
}

/** Splits a complete SSE body into the `data:` payload of each event. */
export function parseSsePayloads(raw: string): string[] {
  const payloads: string[] = [];
  let current: string[] = [];

  for (const line of raw.split(/\r?\n/)) {
    if (line === '') {
      if (current.length > 0) {
        payloads.push(current.join('\n'));
        current = [];
      }
      continue;
    }

    if (line.startsWith('data:')) {
      current.push(line.slice(5).replace(/^ /, ''));
    }
  }

  if (current.length > 0) {
    payloads.push(current.join('\n'));
  }

  return payloads;
}

/** Incremental SSE parser used while reading a response stream chunk by chunk. */
export function createSseParser(onPayload: (payload: string) => void) {
  let buffer = '';
  let dataLines: string[] = [];

  function consumeLine(line: string) {
    const value = line.endsWith('\r') ? line.slice(0, -1) : line;

    if (value === '') {
      if (dataLines.length > 0) {
        onPayload(dataLines.join('\n'));
        dataLines = [];
      }
      return;
    }

    if (value.startsWith('data:')) {
      dataLines.push(value.slice(5).replace(/^ /, ''));
    }
  }

  return {
    push(chunk: string) {
      buffer += chunk;
      let index = buffer.indexOf('\n');

      while (index !== -1) {
        consumeLine(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf('\n');
      }
    },
    flush() {
      if (buffer.length > 0) {
        consumeLine(buffer);
        buffer = '';
      }

      if (dataLines.length > 0) {
        onPayload(dataLines.join('\n'));
        dataLines = [];
      }
    },
  };
}

type ByteReader = {
  read: () => Promise<{ done: boolean; value?: Uint8Array }>;
};

/** POSTs a streaming request and forwards each SSE `data:` payload. */
async function postSse(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: CompletionOptions,
  onPayload: (payload: string) => void
): Promise<void> {
  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  // A streamed reply can legitimately take longer than a buffered request, so
  // the deadline measures inactivity rather than total response time.
  const armTimeout = () => {
    if (timeout) {
      clearTimeout(timeout);
    }
    timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
  };

  armTimeout();

  const onAbort = () => {
    cancelled = true;
    controller.abort();
  };

  if (options.signal?.aborted) {
    cancelled = true;
    controller.abort();
  } else {
    options.signal?.addEventListener('abort', onAbort, { once: true });
  }

  try {
    let response: Response;

    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { ...headers, Accept: 'text/event-stream' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (cancelled || options.signal?.aborted) {
        throw new AiError('AI request cancelled.');
      }

      if (timedOut || (error instanceof Error && error.name === 'AbortError')) {
        throw new AiError('The request timed out. Check your connection and try again.');
      }

      throw new AiError('Could not reach the AI provider. Check your internet connection.');
    }

    if (!response.ok) {
      const raw = await response.text().catch(() => '');
      let data: JsonRecord | null = null;

      try {
        data = raw ? (JSON.parse(raw) as JsonRecord) : null;
      } catch {
        data = null;
      }

      const errorObject = asRecord(data?.error);
      const message =
        asString(errorObject?.message) || asString(data?.message) || raw || `HTTP ${response.status}`;
      throw new AiError(friendlyError(response.status, message), response.status);
    }

    armTimeout();
    let received = 0;
    const emit = (payload: string) => {
      received += 1;
      armTimeout();
      onPayload(payload);
    };

    const maybeBody = response.body as unknown as { getReader?: () => ByteReader } | null;
    const reader = maybeBody?.getReader?.();

    if (reader) {
      const decoder = new TextDecoder();
      const parser = createSseParser(emit);

      try {
        while (true) {
          if (options.signal?.aborted) {
            throw new AiError('AI request cancelled.');
          }

          const { done, value } = await reader.read();

          if (done) {
            break;
          }

          armTimeout();
          parser.push(decoder.decode(value ?? new Uint8Array(), { stream: true }));
        }

        parser.push(decoder.decode());
        parser.flush();
      } catch (error) {
        if (cancelled || options.signal?.aborted) {
          throw new AiError('AI request cancelled.');
        }

        if (timedOut || (error instanceof Error && error.name === 'AbortError')) {
          throw new AiError('The request timed out. Check your connection and try again.');
        }

        throw error;
      }
    } else {
      const raw = await response.text();

      for (const payload of parseSsePayloads(raw)) {
        emit(payload);
      }

      // Some proxies ignore `stream: true` and return a plain JSON body.
      if (received === 0 && raw.trim().startsWith('{')) {
        emit(raw.trim());
      }
    }
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

function parseStreamChunk(payload: string): JsonRecord {
  try {
    const value = JSON.parse(payload) as unknown;
    return asRecord(value) ?? {};
  } catch {
    throw new AiError('The AI provider returned an unexpected streaming response.');
  }
}

/**
 * Some providers report failures inside a 200 SSE stream instead of an HTTP
 * error. Detect both OpenAI-style `{ error: { message } }` and Gemini-style
 * `{ error: { code, message } }` payloads so they cannot look like an empty reply.
 */
function providerStreamError(chunk: JsonRecord): AiError | null {
  const error = asRecord(chunk.error);

  if (!error && typeof chunk.error !== 'string') {
    return null;
  }

  const rawStatus =
    typeof error?.code === 'number'
      ? error.code
      : typeof error?.status === 'number'
        ? error.status
        : null;
  const status = rawStatus !== null && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : null;
  const detail =
    asString(error?.message) ||
    (typeof chunk.error === 'string' ? chunk.error : '') ||
    asString(chunk.message) ||
    'The AI provider returned an error.';

  return new AiError(status ? friendlyError(status, detail) : detail.slice(0, 240), status);
}

function toOpenAiMessages(messages: LlmMessage[]): JsonRecord[] {
  return messages.map((message) => {
    if (message.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: message.toolCallId,
        content: message.content,
      };
    }

    if (message.role === 'assistant') {
      const result: JsonRecord = {
        role: 'assistant',
        content: message.content || null,
      };

      if (message.toolCalls.length > 0) {
        result.tool_calls = message.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        }));
      }

      return result;
    }

    if (message.role === 'system') {
      return { role: 'system', content: message.content };
    }

    const attachments = message.attachments ?? [];
    const images = safeImageAttachments(attachments);
    const documentText = buildAttachmentText(attachments.filter((item) => item.kind === 'document'));
    const text = message.content.trim() ? message.content : documentText || '(see attachment)';
    const baseText = documentText && text !== documentText ? `${text}\n\n${documentText}` : text;

    if (images.length === 0) {
      return { role: 'user', content: baseText };
    }

    return {
      role: 'user',
      content: [
        { type: 'text', text: baseText },
        ...images.map((image) => ({
          type: 'image_url',
          image_url: { url: `data:${image.mimeType};base64,${image.data}` },
        })),
      ],
    };
  });
}

async function openAiCompletion(
  settings: AiSettings,
  messages: LlmMessage[],
  tools: LlmToolDefinition[],
  options: CompletionOptions = {}
): Promise<LlmTurn> {
  const body: JsonRecord = {
    model: settings.model,
    messages: toOpenAiMessages(messages),
  };

  if (options.maxTokens !== undefined) {
    body.max_tokens = options.maxTokens;
  }

  if (tools.length > 0) {
    body.tools = tools.map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
    body.tool_choice = 'auto';
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const apiKey = settings.apiKey.trim();

  // Never leak a saved cloud key to a local endpoint.
  if (apiKey && settings.mode !== 'local') {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const url = buildUrl(settings.baseUrl, '/chat/completions');

  if (options.onTextDelta) {
    body.stream = true;

    const textParts: string[] = [];
    const calls = new Map<number, { id: string; name: string; arguments: string }>();

    await postSse(url, headers, body, options, (payload) => {
      if (payload === '[DONE]') {
        return;
      }

      const chunk = parseStreamChunk(payload);
      const streamError = providerStreamError(chunk);

      if (streamError) {
        throw streamError;
      }

      const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
      const choice = asRecord(choices[0]);
      const delta = asRecord(choice?.delta) ?? asRecord(choice?.message);
      const content = asString(delta?.content);

      if (content) {
        textParts.push(content);
        options.onTextDelta?.(content);
      }

      const rawToolCalls = Array.isArray(delta?.tool_calls) ? delta.tool_calls : [];

      rawToolCalls.forEach((value, index) => {
        const entry = asRecord(value);

        if (!entry) {
          return;
        }

        const position = typeof entry.index === 'number' ? entry.index : index;
        const existing = calls.get(position) ?? { id: '', name: '', arguments: '' };
        const id = asString(entry.id);
        const fn = asRecord(entry.function);

        if (id) {
          existing.id = id;
        }

        if (fn) {
          const name = asString(fn.name);

          if (name) {
            existing.name = name;
          }

          existing.arguments += asString(fn.arguments);
        }

        calls.set(position, existing);
      });
    });

    const toolCalls: LlmToolCall[] = Array.from(calls.entries())
      .sort(([left], [right]) => left - right)
      .filter(([, call]) => call.name.length > 0)
      .map(([position, call]) => ({
        id: call.id || `call_${position}`,
        name: call.name,
        arguments: call.arguments || '{}',
      }));

    return {
      text: textParts.join('').trim(),
      toolCalls,
    };
  }

  const data = await postJson(url, headers, body, options.signal);

  const choices = Array.isArray(data.choices) ? data.choices : [];
  const choice = asRecord(choices[0]);
  const message = asRecord(choice?.message);

  if (!message) {
    throw new AiError('The provider returned an unexpected response.');
  }

  const rawToolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const toolCalls: LlmToolCall[] = [];

  rawToolCalls.forEach((value, index) => {
    const call = asRecord(value);
    const fn = asRecord(call?.function);

    if (!fn || !asString(fn.name)) {
      return;
    }

    toolCalls.push({
      id: asString(call?.id) || `call_${index}`,
      name: asString(fn.name),
      arguments: asString(fn.arguments) || '{}',
    });
  });

  return {
    text: asString(message.content).trim(),
    toolCalls,
  };
}

function toGeminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(toGeminiSchema);
  }

  const record = asRecord(value);

  if (!record) {
    return value;
  }

  const result: JsonRecord = {};

  for (const [key, entry] of Object.entries(record)) {
    if (key === 'additionalProperties' || key === '$schema') {
      continue;
    }

    if (key === 'type' && typeof entry === 'string') {
      result.type = entry.toUpperCase();
      continue;
    }

    if (key === 'properties') {
      const properties = asRecord(entry);
      result.properties = properties
        ? Object.fromEntries(
            Object.entries(properties).map(([name, schema]) => [name, toGeminiSchema(schema)])
          )
        : entry;
      continue;
    }

    result[key] = toGeminiSchema(entry);
  }

  return result;
}

type GeminiPart = {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name?: string; args?: unknown };
  functionResponse?: { name?: string; response?: unknown };
};

function parseToolArguments(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function toGeminiContents(
  messages: LlmMessage[]
): { role: 'user' | 'model'; parts: GeminiPart[] }[] {
  // Function responses must be user turns, placed after the model turn that
  // requested them.
  const withTools: { role: 'user' | 'model'; parts: GeminiPart[] }[] = [];

  for (const message of messages) {
    if (message.role === 'system') {
      continue;
    }

    if (message.role === 'tool') {
      const last = withTools[withTools.length - 1];
      const part: GeminiPart = {
        functionResponse: {
          name: message.name,
          response: { result: message.content },
        },
      };

      if (last && last.role === 'user') {
        last.parts.push(part);
      } else {
        withTools.push({ role: 'user', parts: [part] });
      }

      continue;
    }

    if (message.role === 'assistant') {
      const parts: GeminiPart[] = [];

      if (message.content) {
        parts.push({ text: message.content });
      }

      for (const call of message.toolCalls) {
        parts.push({
          functionCall: { name: call.name, args: parseToolArguments(call.arguments) },
        });
      }

      withTools.push({ role: 'model', parts });
      continue;
    }

    const attachments = message.attachments ?? [];
    const images = safeImageAttachments(attachments);
    const documentText = buildAttachmentText(attachments.filter((item) => item.kind === 'document'));
    const text = message.content.trim() ? message.content : documentText || '(see attachment)';
    const baseText = documentText && text !== documentText ? `${text}\n\n${documentText}` : text;
    const parts: GeminiPart[] = [{ text: baseText }];

    for (const image of images) {
      parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
    }

    withTools.push({ role: 'user', parts });
  }

  // Merge adjacent turns with the same role, as Gemini expects an
  // alternating conversation.
  const merged: { role: 'user' | 'model'; parts: GeminiPart[] }[] = [];

  for (const content of withTools) {
    if (content.parts.length === 0) {
      continue;
    }

    const last = merged[merged.length - 1];

    if (last && last.role === content.role) {
      last.parts.push(...content.parts);
    } else {
      merged.push({ role: content.role, parts: [...content.parts] });
    }
  }

  return merged;
}

async function geminiCompletion(
  settings: AiSettings,
  messages: LlmMessage[],
  tools: LlmToolDefinition[],
  options: CompletionOptions = {}
): Promise<LlmTurn> {
  const systemText = messages
    .filter((message): message is Extract<LlmMessage, { role: 'system' }> => message.role === 'system')
    .map((message) => message.content)
    .join('\n\n');

  const body: JsonRecord = {
    contents: toGeminiContents(messages),
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: options.maxTokens ?? 2048,
    },
  };

  if (systemText) {
    body.systemInstruction = { parts: [{ text: systemText }] };
  }

  if (tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          parameters: toGeminiSchema(tool.parameters),
        })),
      },
    ];
    body.toolConfig = { functionCallingConfig: { mode: 'AUTO' } };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-goog-api-key': settings.apiKey,
  };
  const streaming = Boolean(options.onTextDelta);
  const method = streaming ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const url = `${buildUrl(settings.baseUrl, '')}/models/${encodeURIComponent(
    settings.model
  )}:${method}`;

  if (streaming) {
    const textParts: string[] = [];
    const toolCalls: LlmToolCall[] = [];
    let blocked = false;

    await postSse(url, headers, body, options, (payload) => {
      const chunk = parseStreamChunk(payload);
      const streamError = providerStreamError(chunk);

      if (streamError) {
        throw streamError;
      }

      if (asString(asRecord(chunk.promptFeedback)?.blockReason)) {
        blocked = true;
      }

      const candidates = Array.isArray(chunk.candidates) ? chunk.candidates : [];
      const content = asRecord(asRecord(candidates[0])?.content);
      const parts = Array.isArray(content?.parts) ? content.parts : [];

      parts.forEach((value, index) => {
        const part = asRecord(value);

        if (!part) {
          return;
        }

        const text = asString(part.text);

        if (text) {
          textParts.push(text);
          options.onTextDelta?.(text);
        }

        const functionCall = asRecord(part.functionCall);
        const name = asString(functionCall?.name);

        if (functionCall && name) {
          toolCalls.push({
            id: `gemini_${Date.now()}_${toolCalls.length}_${index}`,
            name,
            arguments: JSON.stringify(functionCall.args ?? {}),
          });
        }
      });
    });

    if (blocked) {
      throw new AiError('The AI provider blocked this request. Try rephrasing it.');
    }

    return {
      text: textParts.join('').trim(),
      toolCalls,
    };
  }

  const data = await postJson(url, headers, body, options.signal);

  const promptFeedback = asRecord(data.promptFeedback);

  if (asString(promptFeedback?.blockReason)) {
    throw new AiError('The AI provider blocked this request. Try rephrasing it.');
  }

  const candidates = Array.isArray(data.candidates) ? data.candidates : [];
  const candidate = asRecord(candidates[0]);
  const content = asRecord(candidate?.content);
  const rawParts = Array.isArray(content?.parts) ? content.parts : [];

  const textParts: string[] = [];
  const toolCalls: LlmToolCall[] = [];

  rawParts.forEach((value, index) => {
    const part = asRecord(value);

    if (!part) {
      return;
    }

    if (typeof part.text === 'string') {
      textParts.push(part.text);
    }

    const functionCall = asRecord(part.functionCall);
    const name = asString(functionCall?.name);

    if (functionCall && name) {
      toolCalls.push({
        id: `gemini_${Date.now()}_${index}`,
        name,
        arguments: JSON.stringify(functionCall.args ?? {}),
      });
    }
  });

  if (!candidate) {
    throw new AiError('The provider returned an unexpected response.');
  }

  return {
    text: textParts.join('').trim(),
    toolCalls,
  };
}

export const openAiAdapter: AiProviderAdapter = {
  id: 'openai-compatible',
  label: 'OpenAI-compatible',
  complete: ({ settings, messages, tools }, options = {}) =>
    openAiCompletion(settings, messages, tools, options),
};

export const geminiAdapter: AiProviderAdapter = {
  id: 'gemini',
  label: 'Google Gemini',
  complete: ({ settings, messages, tools }, options = {}) =>
    geminiCompletion(settings, messages, tools, options),
};

/** Native Ollama `/api/chat` adapter (no OpenAI-compatible `/v1` proxy). */
export const ollamaAdapter: AiProviderAdapter = {
  id: 'ollama-native',
  label: 'Ollama (native)',
  complete: ({ settings, messages, tools }, options = {}) =>
    ollamaChat(settings, messages, tools, {
      onTextDelta: options.onTextDelta,
      signal: options.signal,
      maxTokens: options.maxTokens,
    }),
};

/**
 * Built-in adapters are installed at module load, not only when the harness
 * spine mounts. Chat must not fail with "No AI adapter is registered" just
 * because a screen rendered before boot or the harness failed to start.
 */
export function registerBuiltInAiAdapters(): void {
  for (const adapter of [openAiAdapter, geminiAdapter, ollamaAdapter]) {
    aiProviderRegistry.register(adapter, { replace: true });
  }
}

registerBuiltInAiAdapters();

export async function requestCompletion(
  settings: AiSettings,
  messages: LlmMessage[],
  tools: LlmToolDefinition[],
  options: CompletionOptions = {}
): Promise<LlmTurn> {
  if (!isAiConfigured(settings)) {
    throw new AiError('AI is not configured yet. Check your provider details in Settings → AI.');
  }

  const adapterId = PROVIDER_PRESETS[settings.provider]?.adapterId ?? 'openai-compatible';
  let adapter = aiProviderRegistry.get(adapterId);

  if (!adapter) {
    registerBuiltInAiAdapters();
    adapter = aiProviderRegistry.get(adapterId);
  }

  if (!adapter) {
    throw new AiError(`No AI adapter is registered for “${settings.provider}”.`);
  }

  return adapter.complete({ settings, messages, tools }, options);
}

export async function pingAi(settings: AiSettings): Promise<string> {
  const turn = await requestCompletion(
    settings,
    [{ role: 'user', content: 'Reply with the single word: OK' }],
    []
  );

  return turn.text || 'OK';
}
