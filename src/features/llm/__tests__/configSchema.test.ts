import {
  DEFAULT_LLM_CONFIG,
  LLM_PROVIDERS,
  isLlmConfigured,
  llmProviderInfo,
  modelMatches,
  normalizeBaseUrl,
  normalizeLlmConfig,
  parseLlmConfig,
  serializeLlmConfig,
  validateLlmConfig,
  type LlmConfig,
} from '../configSchema';

function validConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
  return {
    provider: 'ollama',
    baseUrl: 'http://192.168.1.20:11434',
    apiKey: '',
    model: 'llama3.2',
    ...overrides,
  };
}

describe('parseLlmConfig', () => {
  it('returns safe defaults for missing or malformed input', () => {
    for (const raw of [null, undefined, '', 'not json', '[]', 'null', '42']) {
      expect(parseLlmConfig(raw)).toEqual(DEFAULT_LLM_CONFIG);
      expect(isLlmConfigured(parseLlmConfig(raw))).toBe(false);
    }
  });

  it('round-trips a saved config through serialize and parse', () => {
    const config = validConfig({
      provider: 'openai-compatible',
      baseUrl: 'http://192.168.1.20:1234/v1',
      apiKey: 'secret-key',
      model: 'gpt-4o-mini',
    });
    expect(parseLlmConfig(serializeLlmConfig(config))).toEqual(config);
  });

  it('normalizes strings and falls back to Ollama for an unknown provider', () => {
    const config = parseLlmConfig(
      JSON.stringify({
        provider: 'future-provider',
        baseUrl: '  192.168.1.20:11434/  ',
        apiKey: '  key  ',
        model: '  llama3.2  ',
      }),
    );

    expect(config).toEqual({
      provider: 'ollama',
      baseUrl: 'http://192.168.1.20:11434',
      apiKey: 'key',
      model: 'llama3.2',
    });
  });
});

describe('normalizeBaseUrl', () => {
  it('adds http:// when the scheme is omitted and strips trailing slashes', () => {
    expect(normalizeBaseUrl('localhost:11434')).toBe('http://localhost:11434');
    expect(normalizeBaseUrl('  http://192.168.1.20:1234/v1///  ')).toBe(
      'http://192.168.1.20:1234/v1',
    );
    expect(normalizeBaseUrl('https://example.com/')).toBe(
      'https://example.com',
    );
    expect(normalizeBaseUrl('   ')).toBe('');
  });

  it('preserves a non-http scheme so validation can reject it', () => {
    expect(normalizeBaseUrl('ftp://example.com/')).toBe(
      'ftp://example.com',
    );
  });
});

describe('validateLlmConfig', () => {
  it('accepts Ollama and OpenAI-compatible configs without a key', () => {
    expect(validateLlmConfig(validConfig())).toEqual({});
    expect(
      validateLlmConfig(
        validConfig({
          provider: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-4o-mini',
        }),
      ),
    ).toEqual({});
    expect(isLlmConfigured(validConfig())).toBe(true);
  });

  it('requires a server URL and a model for saving', () => {
    const errors = validateLlmConfig(
      validConfig({ baseUrl: '', model: '' }),
    );
    expect(errors.baseUrl).toBeDefined();
    expect(errors.model).toBeDefined();
  });

  it('allows testing without a model when requireModel is false', () => {
    expect(
      validateLlmConfig(validConfig({ model: '' }), { requireModel: false }),
    ).toEqual({});
  });

  it('rejects invalid URLs, credentials in the URL, query strings, and bad schemes', () => {
    expect(validateLlmConfig(validConfig({ baseUrl: '   ' })).baseUrl).toBeDefined();
    expect(
      validateLlmConfig(validConfig({ baseUrl: 'http://' })).baseUrl,
    ).toBeDefined();
    expect(
      validateLlmConfig(validConfig({ baseUrl: 'ftp://host:11434' })).baseUrl,
    ).toBeDefined();
    expect(
      validateLlmConfig(validConfig({ baseUrl: 'http://user:pass@host:11434' }))
        .baseUrl,
    ).toBeDefined();
    expect(
      validateLlmConfig(validConfig({ baseUrl: 'http://host:11434/?x=1' }))
        .baseUrl,
    ).toBeDefined();
  });

  it('rejects line breaks in the password / API key', () => {
    expect(
      validateLlmConfig(validConfig({ apiKey: 'line1\nline2' })).apiKey,
    ).toBeDefined();
  });

  it('rejects an unknown provider', () => {
    expect(
      validateLlmConfig(
        validConfig({ provider: 'unknown' as LlmConfig['provider'] }),
      ).provider,
    ).toBeDefined();
  });
});

describe('provider metadata', () => {
  it('lists Ollama and an OpenAI-compatible provider', () => {
    expect(LLM_PROVIDERS.map((provider) => provider.id)).toEqual([
      'ollama',
      'openai-compatible',
    ]);
    expect(llmProviderInfo('ollama').urlPlaceholder).toContain('11434');
    expect(llmProviderInfo('openai-compatible').urlPlaceholder).toContain(
      '/v1',
    );
  });
});

describe('normalizeLlmConfig and modelMatches', () => {
  it('trims values and falls back on invalid provider values', () => {
    expect(
      normalizeLlmConfig({
        provider: 'bad' as LlmConfig['provider'],
        baseUrl: ' http://host:11434/ ',
        apiKey: ' key ',
        model: ' model ',
      }),
    ).toEqual({
      provider: 'ollama',
      baseUrl: 'http://host:11434',
      apiKey: 'key',
      model: 'model',
    });
  });

  it('matches exact names and implicit :latest tags', () => {
    expect(modelMatches('llama3.2', 'llama3.2:latest')).toBe(true);
    expect(modelMatches('llama3.2:latest', 'llama3.2')).toBe(true);
    expect(modelMatches('LLAMA3.2', 'llama3.2:latest')).toBe(true);
    expect(modelMatches('llama3.2', 'llama3.2:3b')).toBe(false);
    expect(modelMatches('', 'llama3.2')).toBe(false);
  });
});
