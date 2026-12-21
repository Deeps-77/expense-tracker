/**
 * Pure configuration logic for the Cloudflare Workers AI chat.
 *
 * The config screen, the settings repository and the provider all share these
 * rules. Credentials and model choice are never bundled with the app: they
 * come from the user's stored settings. The numeric defaults below are only
 * starting values for the form and can be changed in the config screen.
 */

export const CHAT_CONFIG_SETTING_KEY = 'chat.config.v1';

/** Shown as an example in the model field; never used as a hidden default. */
export const CHAT_MODEL_PLACEHOLDER = '@cf/meta/llama-3.1-8b-instruct';

export interface ChatConfig {
  /** Cloudflare account ID that owns Workers AI access. */
  accountId: string;
  /** Cloudflare API token with Workers AI permission. Stored on-device. */
  apiToken: string;
  /** Workers AI model ID, e.g. "@cf/meta/llama-3.1-8b-instruct". */
  model: string;
  temperature: number;
  maxTokens: number;
  /** Number of previous chat messages sent with each new question. */
  historyLimit: number;
  /** Number of recent months included in the spending snapshot. */
  contextMonths: number;
  /** Recent individual transactions included; 0 hides them. */
  recentTransactionsLimit: number;
  /** Off by default: transaction notes stay on-device unless opted in. */
  includeNotes: boolean;
}

export type ChatConfigErrors = Partial<Record<keyof ChatConfig, string>>;

export const CHAT_CONFIG_LIMITS = {
  temperature: { min: 0, max: 2 },
  maxTokens: { min: 64, max: 4096 },
  historyLimit: { min: 0, max: 40 },
  contextMonths: { min: 1, max: 24 },
  recentTransactionsLimit: { min: 0, max: 50 },
} as const;

export const DEFAULT_CHAT_CONFIG: ChatConfig = {
  accountId: '',
  apiToken: '',
  model: '',
  temperature: 0.2,
  maxTokens: 512,
  historyLimit: 8,
  contextMonths: 6,
  recentTransactionsLimit: 10,
  includeNotes: false,
};

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(value, min), max);
}

function clampInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(Math.max(Math.round(value), min), max);
}

/**
 * Parses a stored JSON blob. Missing, malformed or out-of-range values fall
 * back safely so a corrupt row never crashes the Chat tab.
 */
export function parseChatConfig(raw: string | null | undefined): ChatConfig {
  if (!raw) {
    return { ...DEFAULT_CHAT_CONFIG };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_CHAT_CONFIG };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ...DEFAULT_CHAT_CONFIG };
  }

  const source = parsed as Record<string, unknown>;

  return {
    accountId: readString(source.accountId),
    apiToken: readString(source.apiToken),
    model: readString(source.model),
    temperature: clampNumber(
      source.temperature,
      DEFAULT_CHAT_CONFIG.temperature,
      CHAT_CONFIG_LIMITS.temperature.min,
      CHAT_CONFIG_LIMITS.temperature.max,
    ),
    maxTokens: clampInteger(
      source.maxTokens,
      DEFAULT_CHAT_CONFIG.maxTokens,
      CHAT_CONFIG_LIMITS.maxTokens.min,
      CHAT_CONFIG_LIMITS.maxTokens.max,
    ),
    historyLimit: clampInteger(
      source.historyLimit,
      DEFAULT_CHAT_CONFIG.historyLimit,
      CHAT_CONFIG_LIMITS.historyLimit.min,
      CHAT_CONFIG_LIMITS.historyLimit.max,
    ),
    contextMonths: clampInteger(
      source.contextMonths,
      DEFAULT_CHAT_CONFIG.contextMonths,
      CHAT_CONFIG_LIMITS.contextMonths.min,
      CHAT_CONFIG_LIMITS.contextMonths.max,
    ),
    recentTransactionsLimit: clampInteger(
      source.recentTransactionsLimit,
      DEFAULT_CHAT_CONFIG.recentTransactionsLimit,
      CHAT_CONFIG_LIMITS.recentTransactionsLimit.min,
      CHAT_CONFIG_LIMITS.recentTransactionsLimit.max,
    ),
    includeNotes:
      typeof source.includeNotes === 'boolean'
        ? source.includeNotes
        : DEFAULT_CHAT_CONFIG.includeNotes,
  };
}

export function serializeChatConfig(config: ChatConfig): string {
  return JSON.stringify({
    accountId: config.accountId.trim(),
    apiToken: config.apiToken.trim(),
    model: config.model.trim(),
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    historyLimit: config.historyLimit,
    contextMonths: config.contextMonths,
    recentTransactionsLimit: config.recentTransactionsLimit,
    includeNotes: config.includeNotes,
  });
}

function validateRange(
  value: number,
  field: keyof typeof CHAT_CONFIG_LIMITS,
  integer: boolean,
  label: string,
): string | null {
  const { min, max } = CHAT_CONFIG_LIMITS[field];
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value))) {
    return integer
      ? `${label} must be a whole number between ${min} and ${max}.`
      : `${label} must be a number between ${min} and ${max}.`;
  }
  if (value < min || value > max) {
    return `${label} must be between ${min} and ${max}.`;
  }
  return null;
}

export interface ValidateChatConfigOptions {
  /**
   * When false, the Cloudflare block may be omitted entirely. This lets a
   * local-LLM user save answer tuning without entering Cloudflare details.
   * A partially filled Cloudflare block is still validated.
   */
  requireCloudflare?: boolean;
}

/** Field-level validation. An empty object means the config is usable. */
export function validateChatConfig(
  config: ChatConfig,
  options: ValidateChatConfigOptions = {},
): ChatConfigErrors {
  const errors: ChatConfigErrors = {};

  const accountId = config.accountId.trim();
  const apiToken = config.apiToken.trim();
  const model = config.model.trim();
  const hasCloudflareDetails = Boolean(accountId || apiToken || model);

  if (options.requireCloudflare !== false || hasCloudflareDetails) {
    if (!accountId) {
      errors.accountId = 'Enter your Cloudflare account ID.';
    } else if (!/^[A-Za-z0-9_-]+$/.test(accountId)) {
      errors.accountId =
        'Account ID can only contain letters, numbers, dashes, and underscores.';
    }

    if (!apiToken) {
      errors.apiToken = 'Enter a Cloudflare API token.';
    } else if (/\s/.test(apiToken)) {
      errors.apiToken = 'API token cannot contain spaces.';
    }

    const [namespace, ...rest] = model.split('/');
    const validModel =
      rest.length > 0 &&
      /^@[A-Za-z0-9_.-]+$/.test(namespace ?? '') &&
      rest.every(
        (segment) =>
          segment !== '.' &&
          segment !== '..' &&
          /^[A-Za-z0-9_.:-]+$/.test(segment),
      );
    if (!model) {
      errors.model = 'Enter a Workers AI model ID.';
    } else if (!validModel) {
      errors.model = `Use a model ID such as ${CHAT_MODEL_PLACEHOLDER}.`;
    }
  }

  const temperatureError = validateRange(
    config.temperature,
    'temperature',
    false,
    'Temperature',
  );
  if (temperatureError) errors.temperature = temperatureError;

  const maxTokensError = validateRange(
    config.maxTokens,
    'maxTokens',
    true,
    'Max answer tokens',
  );
  if (maxTokensError) errors.maxTokens = maxTokensError;

  const historyLimitError = validateRange(
    config.historyLimit,
    'historyLimit',
    true,
    'Previous messages',
  );
  if (historyLimitError) errors.historyLimit = historyLimitError;

  const contextMonthsError = validateRange(
    config.contextMonths,
    'contextMonths',
    true,
    'Months of history',
  );
  if (contextMonthsError) errors.contextMonths = contextMonthsError;

  const recentError = validateRange(
    config.recentTransactionsLimit,
    'recentTransactionsLimit',
    true,
    'Recent transactions',
  );
  if (recentError) errors.recentTransactionsLimit = recentError;

  return errors;
}

export function isChatConfigured(config: ChatConfig): boolean {
  return Object.keys(validateChatConfig(config)).length === 0;
}

/** Raw text values shown in the config form. */
export interface ChatConfigFormValues {
  accountId: string;
  apiToken: string;
  model: string;
  temperature: string;
  maxTokens: string;
  historyLimit: string;
  contextMonths: string;
  recentTransactionsLimit: string;
  includeNotes: boolean;
}

export function chatConfigToForm(config: ChatConfig): ChatConfigFormValues {
  return {
    accountId: config.accountId,
    apiToken: config.apiToken,
    model: config.model,
    temperature: String(config.temperature),
    maxTokens: String(config.maxTokens),
    historyLimit: String(config.historyLimit),
    contextMonths: String(config.contextMonths),
    recentTransactionsLimit: String(config.recentTransactionsLimit),
    includeNotes: config.includeNotes,
  };
}

function parseNumberInput(
  raw: string,
  options: { integer: boolean },
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^-?\d+$/.test(trimmed) && !(!options.integer && /^-?\d*\.\d+$/.test(trimmed))) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  if (options.integer && !Number.isInteger(value)) return null;
  return value;
}

export interface ParseChatConfigFormResult {
  config: ChatConfig;
  errors: ChatConfigErrors;
}

/**
 * Converts form text into a config plus field errors. Numeric fields that fail
 * to parse fall back to defaults in `config`; the form must not save when
 * `errors` is non-empty.
 */
export function parseChatConfigForm(
  values: ChatConfigFormValues,
  options: ValidateChatConfigOptions = {},
): ParseChatConfigFormResult {
  const errors: ChatConfigErrors = {};

  const readNumber = (
    raw: string,
    field: 'temperature' | 'maxTokens' | 'historyLimit' | 'contextMonths' | 'recentTransactionsLimit',
    integer: boolean,
  ): number => {
    const parsed = parseNumberInput(raw, { integer });
    if (parsed === null) {
      errors[field] = integer
        ? 'Enter a whole number.'
        : 'Enter a number such as 0.2.';
      return DEFAULT_CHAT_CONFIG[field];
    }
    return parsed;
  };

  const config: ChatConfig = {
    accountId: values.accountId.trim(),
    apiToken: values.apiToken.trim(),
    model: values.model.trim(),
    temperature: readNumber(values.temperature, 'temperature', false),
    maxTokens: readNumber(values.maxTokens, 'maxTokens', true),
    historyLimit: readNumber(values.historyLimit, 'historyLimit', true),
    contextMonths: readNumber(values.contextMonths, 'contextMonths', true),
    recentTransactionsLimit: readNumber(
      values.recentTransactionsLimit,
      'recentTransactionsLimit',
      true,
    ),
    includeNotes: Boolean(values.includeNotes),
  };

  const validation = validateChatConfig(config, options);
  for (const [key, message] of Object.entries(validation) as [
    keyof ChatConfig,
    string,
  ][]) {
    // Keep the more specific parse error when one is already present.
    if (!errors[key]) {
      errors[key] = message;
    }
  }

  return { config, errors };
}
