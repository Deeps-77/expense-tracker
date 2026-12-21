/**
 * Minimal Cloudflare Workers AI REST client.
 *
 * Endpoint: POST https://api.cloudflare.com/client/v4/accounts/{id}/ai/run/{model}
 * Docs: https://developers.cloudflare.com/workers-ai/get-started/rest-api/
 *
 * The account ID, token, model and generation options all come from the
 * caller's stored config — nothing is bundled in the app.
 */

export type ChatRole = 'system' | 'user' | 'assistant';

export interface WorkersAiMessage {
  role: ChatRole;
  content: string;
}

export interface WorkersAiCallOptions {
  accountId: string;
  apiToken: string;
  model: string;
  temperature: number;
  maxTokens: number;
  messages: WorkersAiMessage[];
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export const WORKERS_AI_API_BASE =
  'https://api.cloudflare.com/client/v4/accounts';
export const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;

/** User-facing failure from the AI request; message is safe to show in chat. */
export class ChatRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatRequestError';
  }
}

/**
 * Builds the run URL. Model IDs contain slashes (e.g. `@cf/meta/...`), so
 * each path segment is encoded separately and `@` is kept readable.
 */
export function workersAiUrl(accountId: string, model: string): string {
  const account = encodeURIComponent(accountId.trim());
  const modelPath = model
    .trim()
    .replace(/^\/+/, '')
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment).replace(/%40/g, '@'))
    .join('/');
  return `${WORKERS_AI_API_BASE}/${account}/ai/run/${modelPath}`;
}

/** Pulls the first human-readable message out of a Workers AI `errors` array. */
export function extractWorkersAiError(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const errors = (payload as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) return null;

  for (const entry of errors) {
    if (typeof entry === 'string' && entry.trim()) {
      return entry.trim();
    }
    if (entry && typeof entry === 'object') {
      const message = (entry as { message?: unknown }).message;
      if (typeof message === 'string' && message.trim()) {
        return message.trim();
      }
    }
  }
  return null;
}

/**
 * Extracts generated text from the Workers AI envelope. Supports the standard
 * `{ result: { response } }` shape plus string results and OpenAI-style
 * `choices` used by some compatible models.
 */
export function extractWorkersAiText(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const result = (payload as { result?: unknown }).result;

  if (typeof result === 'string' && result.trim()) {
    return result.trim();
  }

  if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    if (typeof record.response === 'string' && record.response.trim()) {
      return record.response.trim();
    }
    if (Array.isArray(record.choices) && record.choices.length > 0) {
      const first = record.choices[0] as {
        message?: { content?: unknown };
        text?: unknown;
      };
      const content = first?.message?.content;
      if (typeof content === 'string' && content.trim()) {
        return content.trim();
      }
      if (typeof first?.text === 'string' && first.text.trim()) {
        return first.text.trim();
      }
    }
  }

  return null;
}

function httpErrorMessage(status: number, detail: string | null): string {
  switch (status) {
    case 400:
      return detail
        ? `Cloudflare rejected the request: ${detail}`
        : 'Cloudflare rejected the request. Check the model ID in AI settings.';
    case 401:
      return 'Cloudflare rejected the API token. Check the API token and account ID in AI settings.';
    case 403:
      return 'This API token does not have permission to run Workers AI. Check its permissions in Cloudflare.';
    case 404:
      return 'Cloudflare could not find that model or account. Check the account ID and model ID in AI settings.';
    case 429:
      return 'Cloudflare rate limit reached. Wait a moment and try again.';
    default:
      if (status >= 500) {
        return 'Cloudflare Workers AI is temporarily unavailable. Try again shortly.';
      }
      return detail
        ? `Cloudflare request failed: ${detail}`
        : `Cloudflare request failed (HTTP ${status}).`;
  }
}

function isAbortError(reason: unknown): boolean {
  return (
    reason instanceof Error &&
    (reason.name === 'AbortError' || reason.name === 'TimeoutError')
  );
}

/** Runs a chat completion and returns the assistant's text. */
export async function callWorkersAi(
  options: WorkersAiCallOptions,
): Promise<string> {
  const fetchFn = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetchFn(workersAiUrl(options.accountId, options.model), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messages: options.messages,
        temperature: options.temperature,
        max_tokens: options.maxTokens,
        stream: false,
      }),
      signal: controller.signal,
    });
  } catch (reason: unknown) {
    if (timedOut || isAbortError(reason)) {
      throw new ChatRequestError(
        'The AI request timed out. Check your connection and try again.',
      );
    }
    throw new ChatRequestError(
      'Could not reach Cloudflare. Check your internet connection and try again.',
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

  const detail = extractWorkersAiError(payload);

  if (!response.ok) {
    throw new ChatRequestError(httpErrorMessage(response.status, detail));
  }

  if (
    payload &&
    typeof payload === 'object' &&
    (payload as { success?: unknown }).success === false
  ) {
    throw new ChatRequestError(
      detail ??
        'Cloudflare returned an error. Check your AI settings and try again.',
    );
  }

  const text = extractWorkersAiText(payload);
  if (!text) {
    throw new ChatRequestError(
      'Cloudflare returned an empty or unexpected response. Try again or check the model ID.',
    );
  }

  return text;
}
