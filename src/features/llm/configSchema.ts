/**
 * Pure configuration logic for the local LLM connection.
 *
 * The settings screen, the settings repository, and the chat provider all
 * share these rules. Nothing is bundled with the app: the URL, optional
 * password/API key, and model name come from the user's stored settings.
 */

export const LLM_CONFIG_SETTING_KEY = 'llm.config.v1';

export const LLM_PROVIDER_IDS = ['ollama', 'openai-compatible'] as const;
export type LlmProviderId = (typeof LLM_PROVIDER_IDS)[number];

export interface LlmConfig {
  provider: LlmProviderId;
  /** Server root, e.g. http://192.168.1.20:11434. */
  baseUrl: string;
  /** Optional Bearer token or local server password. */
  apiKey: string;
  /** Model name or ID exposed by the server. */
  model: string;
}

export type LlmConfigErrors = Partial<Record<keyof LlmConfig, string>>;

export interface LlmProviderInfo {
  id: LlmProviderId;
  label: string;
  description: string;
  urlPlaceholder: string;
  urlHint: string;
  modelPlaceholder: string;
  modelHint: string;
}

export const LLM_PROVIDERS: readonly LlmProviderInfo[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    description: 'Native /api/tags and /api/chat endpoints',
    urlPlaceholder: 'http://192.168.1.20:11434',
    urlHint:
      'Use the computer’s LAN IP when Ollama runs on another device. On this phone, use http://localhost:11434.',
    modelPlaceholder: 'llama3.2',
    modelHint: 'Load the installed models, or type a model name.',
  },
  {
    id: 'openai-compatible',
    label: 'OpenAI-compatible',
    description: 'LM Studio, llama.cpp, vLLM, LocalAI, OpenAI, and more',
    urlPlaceholder: 'http://192.168.1.20:1234/v1',
    urlHint:
      'Enter the API base URL. If the server has no path, /v1 is added automatically.',
    modelPlaceholder: 'gpt-4o-mini',
    modelHint: 'Load the server’s model list, or type a model ID.',
  },
];

export const DEFAULT_LLM_CONFIG: LlmConfig = {
  provider: 'ollama',
  baseUrl: '',
  apiKey: '',
  model: '',
};

export function llmProviderInfo(id: LlmProviderId): LlmProviderInfo {
  return LLM_PROVIDERS.find((provider) => provider.id === id) ?? LLM_PROVIDERS[0]!;
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Adds http:// when the scheme is missing and removes trailing slashes. */
export function normalizeBaseUrl(raw: string): string {
  let value = raw.trim();
  if (!value) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    value = `http://${value}`;
  }
  return value.replace(/\/+$/, '');
}

export function normalizeLlmConfig(config: LlmConfig): LlmConfig {
  return {
    provider: LLM_PROVIDER_IDS.includes(config.provider)
      ? config.provider
      : DEFAULT_LLM_CONFIG.provider,
    baseUrl: normalizeBaseUrl(config.baseUrl),
    apiKey: config.apiKey.trim(),
    model: config.model.trim(),
  };
}

/** Parses a stored JSON blob; malformed input falls back to safe defaults. */
export function parseLlmConfig(raw: string | null | undefined): LlmConfig {
  if (!raw) {
    return { ...DEFAULT_LLM_CONFIG };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_LLM_CONFIG };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...DEFAULT_LLM_CONFIG };
  }

  const source = parsed as Record<string, unknown>;
  const provider = LLM_PROVIDER_IDS.includes(source.provider as LlmProviderId)
    ? (source.provider as LlmProviderId)
    : DEFAULT_LLM_CONFIG.provider;

  return normalizeLlmConfig({
    provider,
    baseUrl: readString(source.baseUrl),
    apiKey: readString(source.apiKey),
    model: readString(source.model),
  });
}

export function serializeLlmConfig(config: LlmConfig): string {
  const normalized = normalizeLlmConfig(config);
  return JSON.stringify({
    provider: normalized.provider,
    baseUrl: normalized.baseUrl,
    apiKey: normalized.apiKey,
    model: normalized.model,
  });
}

export interface ValidateLlmConfigOptions {
  /** False lets the settings screen test a URL before a model is chosen. */
  requireModel?: boolean;
}

/** Field-level validation. An empty object means the config is usable. */
export function validateLlmConfig(
  config: LlmConfig,
  options: ValidateLlmConfigOptions = {},
): LlmConfigErrors {
  const errors: LlmConfigErrors = {};

  if (!LLM_PROVIDER_IDS.includes(config.provider)) {
    errors.provider = 'Choose a provider.';
  }

  const baseUrl = normalizeBaseUrl(config.baseUrl);
  if (!baseUrl) {
    errors.baseUrl = 'Enter the server URL.';
  } else if (baseUrl.length > 2048) {
    errors.baseUrl = 'Server URL is too long.';
  } else {
    try {
      const url = new URL(baseUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        errors.baseUrl = 'Use an http:// or https:// URL.';
      } else if (!url.hostname) {
        errors.baseUrl = 'Enter a complete server URL.';
      } else if (url.username || url.password) {
        errors.baseUrl =
          'Remove the username and password from the URL; use the password field instead.';
      } else if (url.search || url.hash) {
        errors.baseUrl =
          'Remove the query string or #fragment from the server URL.';
      }
    } catch {
      errors.baseUrl =
        'Enter a valid URL, for example http://192.168.1.20:11434.';
    }
  }

  const apiKey = config.apiKey.trim();
  if (/[\r\n]/.test(apiKey)) {
    errors.apiKey = 'Password / API key cannot contain line breaks.';
  } else if (apiKey.length > 1024) {
    errors.apiKey = 'Password / API key is too long.';
  }

  const model = config.model.trim();
  if (options.requireModel !== false && !model) {
    errors.model = 'Enter or choose a model.';
  } else if (model.length > 200) {
    errors.model = 'Model name is too long.';
  }

  return errors;
}

export function isLlmConfigured(config: LlmConfig): boolean {
  return Object.keys(validateLlmConfig(config)).length === 0;
}

/**
 * Ollama treats `llama3.2` and `llama3.2:latest` as the same model, while
 * OpenAI-style servers may use either form. Match both for model selection.
 */
export function modelMatches(requested: string, available: string): boolean {
  const a = requested.trim().toLowerCase();
  const b = available.trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  if (!a.includes(':') && b === `${a}:latest`) return true;
  if (!b.includes(':') && a === `${b}:latest`) return true;
  return false;
}
