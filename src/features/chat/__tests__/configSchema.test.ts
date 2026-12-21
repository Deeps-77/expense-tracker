import {
  CHAT_CONFIG_LIMITS,
  DEFAULT_CHAT_CONFIG,
  chatConfigToForm,
  isChatConfigured,
  parseChatConfig,
  parseChatConfigForm,
  serializeChatConfig,
  validateChatConfig,
  type ChatConfig,
} from '../configSchema';

function validConfig(overrides: Partial<ChatConfig> = {}): ChatConfig {
  return {
    accountId: 'abc123',
    apiToken: 'secret-token',
    model: '@cf/meta/llama-3.1-8b-instruct',
    temperature: 0.2,
    maxTokens: 512,
    historyLimit: 8,
    contextMonths: 6,
    recentTransactionsLimit: 10,
    includeNotes: false,
    ...overrides,
  };
}

describe('parseChatConfig', () => {
  it('returns blank credentials and defaults for missing or invalid input', () => {
    for (const raw of [null, undefined, '', 'not json', '[]', 'null', '42']) {
      const config = parseChatConfig(raw);
      expect(config).toEqual(DEFAULT_CHAT_CONFIG);
      expect(config.accountId).toBe('');
      expect(config.apiToken).toBe('');
      expect(config.model).toBe('');
      expect(isChatConfigured(config)).toBe(false);
    }
  });

  it('round-trips a saved config through serialize and parse', () => {
    const config = validConfig({
      temperature: 0.7,
      maxTokens: 1024,
      historyLimit: 12,
      contextMonths: 3,
      recentTransactionsLimit: 0,
      includeNotes: true,
    });
    expect(parseChatConfig(serializeChatConfig(config))).toEqual(config);
  });

  it('trims stored strings and clamps out-of-range or wrong-typed values', () => {
    const config = parseChatConfig(
      JSON.stringify({
        accountId: '  acc-1  ',
        apiToken: '  tok  ',
        model: '  @cf/meta/model  ',
        temperature: 99,
        maxTokens: 1,
        historyLimit: 'many',
        contextMonths: 0,
        recentTransactionsLimit: 9999,
        includeNotes: 'yes',
      }),
    );

    expect(config.accountId).toBe('acc-1');
    expect(config.apiToken).toBe('tok');
    expect(config.model).toBe('@cf/meta/model');
    expect(config.temperature).toBe(CHAT_CONFIG_LIMITS.temperature.max);
    expect(config.maxTokens).toBe(CHAT_CONFIG_LIMITS.maxTokens.min);
    expect(config.historyLimit).toBe(DEFAULT_CHAT_CONFIG.historyLimit);
    expect(config.contextMonths).toBe(CHAT_CONFIG_LIMITS.contextMonths.min);
    expect(config.recentTransactionsLimit).toBe(
      CHAT_CONFIG_LIMITS.recentTransactionsLimit.max,
    );
    expect(config.includeNotes).toBe(false);
  });
});

describe('validateChatConfig', () => {
  it('accepts a complete valid config', () => {
    expect(validateChatConfig(validConfig())).toEqual({});
    expect(isChatConfigured(validConfig())).toBe(true);
  });

  it('requires account id, API token, and model', () => {
    const errors = validateChatConfig(
      validConfig({ accountId: '', apiToken: '', model: '' }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'accountId',
      'apiToken',
      'model',
    ]);
  });

  it('rejects malformed credentials and model IDs', () => {
    expect(
      validateChatConfig(validConfig({ accountId: 'bad id/with space' }))
        .accountId,
    ).toBeDefined();
    expect(
      validateChatConfig(validConfig({ apiToken: 'has space' })).apiToken,
    ).toBeDefined();
    expect(
      validateChatConfig(validConfig({ model: 'https://example.com/model' }))
        .model,
    ).toBeDefined();
    expect(
      validateChatConfig(validConfig({ model: '@cf/meta/../escape' })).model,
    ).toBeDefined();
  });

  it('reports numeric fields outside their configured ranges', () => {
    const errors = validateChatConfig(
      validConfig({
        temperature: 3,
        maxTokens: 10,
        historyLimit: -1,
        contextMonths: 25,
        recentTransactionsLimit: 51,
      }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      'contextMonths',
      'historyLimit',
      'maxTokens',
      'recentTransactionsLimit',
      'temperature',
    ]);
  });

  it('rejects non-integer values for integer fields', () => {
    const errors = validateChatConfig(
      validConfig({ maxTokens: 512.5, contextMonths: 6.2 }),
    );
    expect(errors.maxTokens).toBeDefined();
    expect(errors.contextMonths).toBeDefined();
  });

  it('can save tuning without Cloudflare when a local LLM is active', () => {
    const localOnly = validConfig({
      accountId: '',
      apiToken: '',
      model: '',
    });
    expect(
      validateChatConfig(localOnly, { requireCloudflare: false }),
    ).toEqual({});
    // Strict validation still treats this as an unconfigured Cloudflare setup.
    expect(Object.keys(validateChatConfig(localOnly)).sort()).toEqual([
      'accountId',
      'apiToken',
      'model',
    ]);
  });

  it('still validates a partially filled Cloudflare block when optional', () => {
    const partial = validConfig({
      accountId: '',
      apiToken: '',
      model: '@cf/meta/llama-3.1-8b-instruct',
    });
    const errors = validateChatConfig(partial, { requireCloudflare: false });
    expect(errors.accountId).toBeDefined();
    expect(errors.apiToken).toBeDefined();
    expect(errors.model).toBeUndefined();
  });
});

describe('parseChatConfigForm', () => {
  it('converts valid form strings into a typed config', () => {
    const config = validConfig({
      temperature: 0.4,
      maxTokens: 800,
      historyLimit: 0,
      contextMonths: 12,
      recentTransactionsLimit: 5,
      includeNotes: true,
    });
    const result = parseChatConfigForm(chatConfigToForm(config));

    expect(result.errors).toEqual({});
    expect(result.config).toEqual(config);
  });

  it('flags empty or non-numeric tuning values', () => {
    const result = parseChatConfigForm({
      ...chatConfigToForm(validConfig()),
      temperature: '',
      maxTokens: 'lots',
      historyLimit: '2.5',
      contextMonths: '0',
      recentTransactionsLimit: '10',
    });

    expect(result.errors.temperature).toBeDefined();
    expect(result.errors.maxTokens).toBeDefined();
    expect(result.errors.historyLimit).toBeDefined();
    expect(result.errors.contextMonths).toBeDefined();
    expect(result.errors.recentTransactionsLimit).toBeUndefined();
  });

  it('keeps credential errors when the rest of the form is valid', () => {
    const result = parseChatConfigForm({
      ...chatConfigToForm(DEFAULT_CHAT_CONFIG),
      temperature: '0.2',
    });

    expect(result.errors.accountId).toBeDefined();
    expect(result.errors.apiToken).toBeDefined();
    expect(result.errors.model).toBeDefined();
    expect(result.config.accountId).toBe('');
  });

  it('skips Cloudflare errors when parsing with requireCloudflare disabled', () => {
    const result = parseChatConfigForm(
      {
        ...chatConfigToForm(DEFAULT_CHAT_CONFIG),
        temperature: '0.5',
      },
      { requireCloudflare: false },
    );

    expect(result.errors).toEqual({});
    expect(result.config.temperature).toBe(0.5);
    expect(result.config.accountId).toBe('');
  });
});
