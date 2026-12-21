import {
  modelMatches,
  normalizeBaseUrl,
  validateLlmConfig,
  type LlmConfig,
  type LlmProviderId,
} from './configSchema';

/**
 * Shared local-LLM client.
 *
 * Ollama uses its native `/api` endpoints. Everything else uses the widely
 * supported OpenAI chat-completions shape, which covers LM Studio, llama.cpp,
 * vLLM, LocalAI, OpenRouter, OpenAI, and most other local or hosted servers.
 *
 * To add a new protocol, add a provider ID in `configSchema.ts` and register
 * an adapter in `PROVIDER_ADAPTERS` below.
 */

export type LlmRole = 'system' | 'user' | 'assistant';

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export interface LlmRequestOptions {
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface LlmChatOptions extends LlmRequestOptions {
  messages: readonly LlmMessage[];
  temperature: number;
  maxTokens: number;
}

export interface LlmConnectionTestResult {
  models: string[];
  modelTested: string | null;
  reply: string | null;
}

export const DEFAULT_LLM_TIMEOUT_MS = 60_000;

/** User-facing failure from the LLM connection; safe to show in the UI. */
export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmError';
  }
}

export function ollamaApiBase(baseUrl: string): string {
  return normalizeBaseUrl(baseUrl).replace(/\/(?:api|v1)$/i, '');
}

export function openAiCompatibleApiBase(baseUrl: string): string {
  const normalized = normalizeBaseUrl(baseUrl);
  try {
    const path = new URL(normalized).pathname.replace(/\/+$/, '');
    if (!path) {
      return `${normalized}/v1`;
    }
  } catch {
    // Invalid URLs are reported by validateLlmConfig before this is used.
  }
  return normalized;
}

export function ollamaTagsUrl(baseUrl: string): string {
  return `${ollamaApiBase(baseUrl)}/api/tags`;
}

export function ollamaChatUrl(baseUrl: string): string {
  return `${ollamaApiBase(baseUrl)}/api/chat`;
}

export function openAiModelsUrl(baseUrl: string): string {
  return `${openAiCompatibleApiBase(baseUrl)}/models`;
}

export function openAiChatUrl(baseUrl: string): string {
  return `${openAiCompatibleApiBase(baseUrl)}/chat/completions`;
}

function authHeaders(apiKey: string): Record<string, string> {
  const key = apiKey.trim();
  return {
    'Content-Type': 'application/json',
    ...(key ? { Authorization: `Bearer ${key}` } : {}),
  };
}

function truncateDetail(value: string): string {
  const singleLine = value.replace(/\s+/g, ' ').trim();
  return singleLine.length > 300
    ? `${singleLine.slice(0, 297)}...`
    : singleLine;
}

/** Pulls the first human-readable message out of an error payload. */
export function extractLlmError(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;

  const fromValue = (value: unknown): string | null => {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
    if (value && typeof value === 'object') {
      const message = (value as { message?: unknown }).message;
      if (typeof message === 'string' && message.trim()) {
        return message.trim();
      }
    }
    return null;
  };

  const record = payload as Record<string, unknown>;
  for (const key of ['error', 'message', 'detail']) {
    const message = fromValue(record[key]);
    if (message) return truncateDetail(message);
  }

  if (Array.isArray(record.errors)) {
    for (const entry of record.errors) {
      const message = fromValue(entry);
      if (message) return truncateDetail(message);
    }
  }

  return null;
}

function httpErrorMessage(status: number, detail: string | null): string {
  switch (status) {
    case 400:
      return detail
        ? `The server rejected the request: ${detail}`
        : 'The server rejected the request. Check the model name and settings.';
    case 401:
      return 'The server rejected the password / API key. Check it and try again.';
    case 403:
      return 'The server refused access. Check the password / API key and permissions.';
    case 404:
      return detail
        ? `The server could not find that endpoint or model: ${detail}`
        : 'The server could not find that endpoint or model. Check the URL, provider type, and model name.';
    case 429:
      return 'The LLM server is rate limiting requests. Wait a moment and try again.';
    default:
      if (status >= 500) {
        return detail
          ? `The LLM server failed: ${detail}`
          : 'The LLM server is temporarily unavailable. Try again shortly.';
      }
      return detail
        ? `The LLM request failed: ${detail}`
        : `The LLM request failed (HTTP ${status}).`;
  }
}

function isAbortError(reason: unknown): boolean {
  return (
    reason instanceof Error &&
    (reason.name === 'AbortError' || reason.name === 'TimeoutError')
  );
}

async function requestJson(
  url: string,
  init: RequestInit,
  options: { fetchImpl: typeof fetch; timeoutMs: number },
): Promise<unknown> {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs);

  let response: Response;
  try {
    response = await options.fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (reason: unknown) {
    if (timedOut || isAbortError(reason)) {
      throw new LlmError(
        'The LLM request timed out. Check that the server is reachable and try again.',
      );
    }
    throw new LlmError(
      'Could not reach the LLM server. Check the URL and that the server is running.',
    );
  } finally {
    clearTimeout(timeout);
  }

  let rawText = '';
  try {
    rawText = await response.text();
  } catch {
    rawText = '';
  }

  let payload: unknown = null;
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = null;
    }
  }

  const detail = extractLlmError(payload);

  if (!response.ok) {
    throw new LlmError(httpErrorMessage(response.status, detail));
  }

  if (!payload || typeof payload !== 'object') {
    throw new LlmError(
      'The server returned an empty or unexpected response. Check the URL and provider type.',
    );
  }

  return payload;
}

function readModelName(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['id', 'name', 'model']) {
      const name = record[key];
      if (typeof name === 'string' && name.trim()) {
        return name.trim();
      }
    }
  }
  return null;
}

function uniqueSortedModels(values: (string | null)[]): string[] {
  return [
    ...new Set(values.filter((value): value is string => Boolean(value))),
  ].sort((a, b) => a.localeCompare(b));
}

/** Parses Ollama's `{ models: [{ name }] }` response. */
export function extractOllamaModelNames(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const models = (payload as { models?: unknown }).models;
  if (!Array.isArray(models)) return [];
  return uniqueSortedModels(models.map(readModelName));
}

/** Parses OpenAI's `{ data: [{ id }] }` response and tolerant variants. */
export function extractOpenAiModelNames(payload: unknown): string[] {
  if (!payload) return [];

  const record =
    typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(record?.data)
      ? record.data
      : Array.isArray(record?.models)
        ? record.models
        : [];

  return uniqueSortedModels(list.map(readModelName));
}

function contentToText(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }

  if (Array.isArray(value)) {
    const parts = value.map((part) => {
      if (typeof part === 'string') return part;
      if (part && typeof part === 'object') {
        const record = part as Record<string, unknown>;
        if (typeof record.text === 'string') return record.text;
        if (typeof record.content === 'string') return record.content;
      }
      return '';
    });
    const joined = parts.join('').trim();
    return joined || null;
  }

  return null;
}

/** Extracts text from Ollama's native chat response. */
export function extractOllamaText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;

  if (record.message && typeof record.message === 'object') {
    const msg = record.message as {
      content?: unknown;
      thinking?: unknown;
      reasoning?: unknown;
      reasoning_content?: unknown;
    };
    const content = contentToText(msg.content);
    if (content) return content;
    const response = contentToText(record.response);
    if (response) return response;
    const reasoning =
      contentToText(msg.thinking) ??
      contentToText(msg.reasoning) ??
      contentToText(msg.reasoning_content);
    if (reasoning) return reasoning;
  }

  const response = contentToText(record.response);
  if (response) return response;

  return extractOpenAiText(payload);
}

/** Extracts text from an OpenAI chat-completions response. */
export function extractOpenAiText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;

  const first = choices[0];
  if (!first || typeof first !== 'object') return null;
  const record = first as Record<string, unknown>;

  if (record.message && typeof record.message === 'object') {
    const msg = record.message as {
      content?: unknown;
      reasoning?: unknown;
      reasoning_content?: unknown;
      thinking?: unknown;
    };
    const content = contentToText(msg.content);
    if (content) return content;
    const text = contentToText(record.text);
    if (text) return text;
    return (
      contentToText(msg.reasoning) ??
      contentToText(msg.reasoning_content) ??
      contentToText(msg.thinking)
    );
  }

  return contentToText(record.text);
}

interface ProviderContext {
  baseUrl: string;
  apiKey: string;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}

interface ProviderChatOptions {
  model: string;
  messages: readonly LlmMessage[];
  temperature: number;
  maxTokens: number;
}

interface ProviderAdapter {
  listModels(context: ProviderContext): Promise<string[]>;
  chat(context: ProviderContext, options: ProviderChatOptions): Promise<string>;
}

const ollamaAdapter: ProviderAdapter = {
  async listModels({ baseUrl, apiKey, fetchImpl, timeoutMs }) {
    const payload = await requestJson(
      ollamaTagsUrl(baseUrl),
      { method: 'GET', headers: authHeaders(apiKey) },
      { fetchImpl, timeoutMs },
    );
    return extractOllamaModelNames(payload);
  },

  async chat(
    { baseUrl, apiKey, fetchImpl, timeoutMs },
    { model, messages, temperature, maxTokens },
  ) {
    const payload = await requestJson(
      ollamaChatUrl(baseUrl),
      {
        method: 'POST',
        headers: authHeaders(apiKey),
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          options: { temperature, num_predict: maxTokens },
        }),
      },
      { fetchImpl, timeoutMs },
    );
    const text = extractOllamaText(payload);
    if (!text) {
      throw new LlmError(
        'The server returned an empty or unexpected reply. Check the model name and provider type.',
      );
    }
    return text;
  },
};

const openAiAdapter: ProviderAdapter = {
  async listModels({ baseUrl, apiKey, fetchImpl, timeoutMs }) {
    const payload = await requestJson(
      openAiModelsUrl(baseUrl),
      { method: 'GET', headers: authHeaders(apiKey) },
      { fetchImpl, timeoutMs },
    );
    return extractOpenAiModelNames(payload);
  },

  async chat(
    { baseUrl, apiKey, fetchImpl, timeoutMs },
    { model, messages, temperature, maxTokens },
  ) {
    const payload = await requestJson(
      openAiChatUrl(baseUrl),
      {
        method: 'POST',
        headers: authHeaders(apiKey),
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: false,
        }),
      },
      { fetchImpl, timeoutMs },
    );
    const text = extractOpenAiText(payload);
    if (!text) {
      throw new LlmError(
        'The server returned an empty or unexpected reply. Check the model name and provider type.',
      );
    }
    return text;
  },
};

const PROVIDER_ADAPTERS: Record<LlmProviderId, ProviderAdapter> = {
  ollama: ollamaAdapter,
  'openai-compatible': openAiAdapter,
};

function providerContext(
  config: LlmConfig,
  options: LlmRequestOptions,
): ProviderContext {
  return {
    baseUrl: normalizeBaseUrl(config.baseUrl),
    apiKey: config.apiKey.trim(),
    fetchImpl: options.fetchImpl ?? fetch,
    timeoutMs: options.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS,
  };
}

function assertUsableConfig(config: LlmConfig, requireModel: boolean): void {
  const errors = validateLlmConfig(config, { requireModel });
  const firstError = Object.values(errors).find(Boolean);
  if (firstError) {
    throw new LlmError(firstError);
  }
}

/** Lists the models exposed by the configured server. */
export async function listLlmModels(
  config: LlmConfig,
  options: LlmRequestOptions = {},
): Promise<string[]> {
  assertUsableConfig(config, false);
  return PROVIDER_ADAPTERS[config.provider].listModels(
    providerContext(config, options),
  );
}

/** Runs a chat completion through the configured local or hosted server. */
export async function runLlmChat(
  config: LlmConfig,
  options: LlmChatOptions,
): Promise<string> {
  assertUsableConfig(config, true);
  return PROVIDER_ADAPTERS[config.provider].chat(
    providerContext(config, options),
    {
      model: config.model.trim(),
      messages: options.messages,
      temperature: options.temperature,
      maxTokens: options.maxTokens,
    },
  );
}

/**
 * Verifies the URL, optional credentials, and model. A model is tested with a
 * tiny completion so the settings screen knows inference actually works.
 */
export async function testLlmConnection(
  config: LlmConfig,
  options: LlmRequestOptions = {},
): Promise<LlmConnectionTestResult> {
  assertUsableConfig(config, false);
  const models = await listLlmModels(config, options);
  const model = config.model.trim();

  if (!model) {
    return { models, modelTested: null, reply: null };
  }

  if (
    models.length > 0 &&
    !models.some((available) => modelMatches(model, available))
  ) {
    const preview = models.slice(0, 8).join(', ');
    const suffix =
      models.length > 8 ? `, and ${models.length - 8} more` : '';
    throw new LlmError(
      `Model "${model}" is not in the server's model list. Available: ${preview}${suffix}.`,
    );
  }

  try {
    const reply = await runLlmChat(config, {
      messages: [
        { role: 'user', content: 'Reply with the single word OK.' },
      ],
      temperature: 0,
      maxTokens: 128,
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
    });
    return { models, modelTested: model, reply };
  } catch (reason: unknown) {
    const message =
      reason instanceof Error ? reason.message : 'Unknown error.';
    throw new LlmError(
      `Connected to the server, but the model test failed: ${message}`,
    );
  }
}
