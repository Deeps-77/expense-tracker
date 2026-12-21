import {
  LlmError,
  extractLlmError,
  extractOllamaModelNames,
  extractOllamaText,
  extractOpenAiModelNames,
  extractOpenAiText,
  listLlmModels,
  ollamaApiBase,
  ollamaChatUrl,
  ollamaTagsUrl,
  openAiChatUrl,
  openAiCompatibleApiBase,
  openAiModelsUrl,
  runLlmChat,
  testLlmConnection,
} from '../client';
import type { LlmConfig } from '../configSchema';

function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () =>
      typeof body === 'string' ? body : JSON.stringify(body),
  } as unknown as Response;
}

interface CapturedCall {
  url: string;
  init?: RequestInit;
}

function mockFetch(responses: { status?: number; body: unknown }[]): {
  calls: CapturedCall[];
  fetchImpl: typeof fetch;
} {
  const calls: CapturedCall[] = [];
  const queue = [...responses];
  const fetchImpl = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = queue.shift() ?? { status: 500, body: { error: 'unexpected call' } };
    return fakeResponse(next.status ?? 200, next.body);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

function ollamaConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
  return {
    provider: 'ollama',
    baseUrl: 'http://192.168.1.20:11434',
    apiKey: '',
    model: 'llama3.2',
    ...overrides,
  };
}

function openAiConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
  return {
    provider: 'openai-compatible',
    baseUrl: 'http://192.168.1.20:1234',
    apiKey: 'secret-key',
    model: 'gpt-4o-mini',
    ...overrides,
  };
}

describe('URL builders', () => {
  it('builds native Ollama endpoints and accepts a pasted /api or /v1 suffix', () => {
    expect(ollamaApiBase('http://host:11434')).toBe('http://host:11434');
    expect(ollamaApiBase('http://host:11434/api/')).toBe('http://host:11434');
    expect(ollamaApiBase('http://host:11434/v1')).toBe('http://host:11434');
    expect(ollamaApiBase('https://proxy.example.com/ollama')).toBe(
      'https://proxy.example.com/ollama',
    );
    expect(ollamaTagsUrl('http://host:11434')).toBe(
      'http://host:11434/api/tags',
    );
    expect(ollamaChatUrl('http://host:11434')).toBe(
      'http://host:11434/api/chat',
    );
  });

  it('adds /v1 to a bare OpenAI-compatible origin but keeps explicit paths', () => {
    expect(openAiCompatibleApiBase('http://localhost:1234')).toBe(
      'http://localhost:1234/v1',
    );
    expect(openAiCompatibleApiBase('http://localhost:1234/v1')).toBe(
      'http://localhost:1234/v1',
    );
    expect(openAiCompatibleApiBase('https://openrouter.ai/api/v1')).toBe(
      'https://openrouter.ai/api/v1',
    );
    expect(openAiModelsUrl('http://localhost:1234')).toBe(
      'http://localhost:1234/v1/models',
    );
    expect(openAiChatUrl('https://openrouter.ai/api/v1')).toBe(
      'https://openrouter.ai/api/v1/chat/completions',
    );
  });
});

describe('response parsers', () => {
  it('extracts and sorts unique model names', () => {
    expect(
      extractOllamaModelNames({
        models: [
          { name: 'qwen2.5:7b' },
          { model: 'llama3.2:latest' },
          { name: 'llama3.2:latest' },
          { name: '  ' },
        ],
      }),
    ).toEqual(['llama3.2:latest', 'qwen2.5:7b']);
    expect(extractOllamaModelNames({ models: 'bad' })).toEqual([]);
    expect(extractOllamaModelNames(null)).toEqual([]);

    expect(
      extractOpenAiModelNames({
        data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }],
      }),
    ).toEqual(['a', 'b']);
    expect(extractOpenAiModelNames([{ id: 'x' }])).toEqual(['x']);
    expect(extractOpenAiModelNames({ models: [{ name: 'y' }] })).toEqual(['y']);
    expect(extractOpenAiModelNames({ data: 'bad' })).toEqual([]);
  });

  it('extracts assistant text from Ollama and OpenAI payloads', () => {
    expect(
      extractOllamaText({ message: { role: 'assistant', content: '  hi  ' } }),
    ).toBe('hi');
    expect(extractOllamaText({ response: 'legacy reply' })).toBe('legacy reply');

    expect(
      extractOpenAiText({ choices: [{ message: { content: ' answer ' } }] }),
    ).toBe('answer');
    expect(
      extractOpenAiText({
        choices: [
          {
            message: {
              content: [
                { type: 'text', text: 'part one ' },
                { type: 'text', text: 'part two' },
              ],
            },
          },
        ],
      }),
    ).toBe('part one part two');
    expect(extractOpenAiText({ choices: [{ text: 'plain' }] })).toBe('plain');
    expect(extractOpenAiText({ choices: [] })).toBeNull();
  });

  it('extracts the first error message', () => {
    expect(extractLlmError({ error: { message: 'bad key' } })).toBe('bad key');
    expect(extractLlmError({ error: 'model missing' })).toBe('model missing');
    expect(extractLlmError({ detail: 'invalid request' })).toBe(
      'invalid request',
    );
    expect(
      extractLlmError({ errors: [{ message: 'first failure' }] }),
    ).toBe('first failure');
    expect(extractLlmError(null)).toBeNull();
  });
});

describe('listLlmModels', () => {
  it('lists Ollama models with optional Bearer auth', async () => {
    const { calls, fetchImpl } = mockFetch([
      {
        body: {
          models: [{ name: 'qwen2.5:7b' }, { name: 'llama3.2:latest' }],
        },
      },
    ]);

    const models = await listLlmModels(ollamaConfig({ apiKey: 'secret' }), {
      fetchImpl,
    });

    expect(models).toEqual(['llama3.2:latest', 'qwen2.5:7b']);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://192.168.1.20:11434/api/tags');
    expect(calls[0]?.init?.method).toBe('GET');
    expect(calls[0]?.init?.headers).toMatchObject({
      Authorization: 'Bearer secret',
    });
  });

  it('omits Authorization when no API key is set', async () => {
    const { calls, fetchImpl } = mockFetch([{ body: { models: [] } }]);
    await listLlmModels(ollamaConfig(), { fetchImpl });
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('lists OpenAI-compatible models from a bare origin', async () => {
    const { calls, fetchImpl } = mockFetch([
      { body: { data: [{ id: 'model-b' }, { id: 'model-a' }] } },
    ]);

    const models = await listLlmModels(openAiConfig(), { fetchImpl });

    expect(models).toEqual(['model-a', 'model-b']);
    expect(calls[0]?.url).toBe('http://192.168.1.20:1234/v1/models');
    expect(calls[0]?.init?.headers).toMatchObject({
      Authorization: 'Bearer secret-key',
    });
  });

  it('reports friendly errors for auth, model, network, and malformed responses', async () => {
    const unauthorized = mockFetch([
      { status: 401, body: { error: 'unauthorized' } },
    ]);
    await expect(
      listLlmModels(openAiConfig(), { fetchImpl: unauthorized.fetchImpl }),
    ).rejects.toThrow(/rejected the password \/ API key/);

    const missing = mockFetch([
      { status: 404, body: { error: 'model not found' } },
    ]);
    await expect(
      listLlmModels(ollamaConfig(), { fetchImpl: missing.fetchImpl }),
    ).rejects.toThrow(/model not found/);

    const malformed = mockFetch([{ body: 'not json' }]);
    await expect(
      listLlmModels(ollamaConfig(), { fetchImpl: malformed.fetchImpl }),
    ).rejects.toThrow(/empty or unexpected response/);

    const offline = (async () => {
      throw new Error('Network request failed');
    }) as unknown as typeof fetch;
    await expect(
      listLlmModels(ollamaConfig(), { fetchImpl: offline }),
    ).rejects.toThrow(/Could not reach the LLM server/);
  });

  it('validates the URL before making a request', async () => {
    const { calls, fetchImpl } = mockFetch([]);
    await expect(
      listLlmModels(ollamaConfig({ baseUrl: '' }), { fetchImpl }),
    ).rejects.toBeInstanceOf(LlmError);
    expect(calls).toHaveLength(0);
  });
});

describe('runLlmChat', () => {
  const messages = [
    { role: 'system' as const, content: 'rules' },
    { role: 'user' as const, content: 'question' },
  ];

  it('calls Ollama /api/chat with tuning options and returns text', async () => {
    const { calls, fetchImpl } = mockFetch([
      { body: { message: { role: 'assistant', content: '  answer  ' } } },
    ]);

    const reply = await runLlmChat(ollamaConfig({ apiKey: 'key' }), {
      messages,
      temperature: 0.2,
      maxTokens: 512,
      fetchImpl,
    });

    expect(reply).toBe('answer');
    expect(calls[0]?.url).toBe('http://192.168.1.20:11434/api/chat');
    expect(calls[0]?.init?.method).toBe('POST');
    const body = JSON.parse(String(calls[0]?.init?.body));
    expect(body).toEqual({
      model: 'llama3.2',
      messages,
      stream: false,
      options: { temperature: 0.2, num_predict: 512 },
    });
  });

  it('calls OpenAI-compatible /chat/completions with max_tokens', async () => {
    const { calls, fetchImpl } = mockFetch([
      { body: { choices: [{ message: { content: 'openai reply' } }] } },
    ]);

    const reply = await runLlmChat(openAiConfig(), {
      messages,
      temperature: 0.4,
      maxTokens: 256,
      fetchImpl,
    });

    expect(reply).toBe('openai reply');
    expect(calls[0]?.url).toBe(
      'http://192.168.1.20:1234/v1/chat/completions',
    );
    const body = JSON.parse(String(calls[0]?.init?.body));
    expect(body).toEqual({
      model: 'gpt-4o-mini',
      messages,
      temperature: 0.4,
      max_tokens: 256,
      stream: false,
    });
  });

  it('rejects an empty reply or missing model', async () => {
    const { fetchImpl } = mockFetch([
      { body: { message: { content: '' } } },
    ]);
    await expect(
      runLlmChat(ollamaConfig(), {
        messages,
        temperature: 0.2,
        maxTokens: 128,
        fetchImpl,
      }),
    ).rejects.toThrow(/empty or unexpected reply/);

    await expect(
      runLlmChat(ollamaConfig({ model: '' }), {
        messages,
        temperature: 0.2,
        maxTokens: 128,
        fetchImpl,
      }),
    ).rejects.toThrow(/Enter or choose a model/);
  });

  it('maps abort errors to a timeout message', async () => {
    const aborting = (async () => {
      const error = new Error('Aborted');
      error.name = 'AbortError';
      throw error;
    }) as unknown as typeof fetch;
    await expect(
      runLlmChat(ollamaConfig(), {
        messages,
        temperature: 0.2,
        maxTokens: 128,
        fetchImpl: aborting,
      }),
    ).rejects.toThrow(/timed out/);
  });
});

describe('testLlmConnection', () => {
  it('checks the model list only when no model is entered', async () => {
    const { calls, fetchImpl } = mockFetch([
      { body: { models: [{ name: 'llama3.2:latest' }] } },
    ]);

    const result = await testLlmConnection(ollamaConfig({ model: '' }), {
      fetchImpl,
    });

    expect(result).toEqual({
      models: ['llama3.2:latest'],
      modelTested: null,
      reply: null,
    });
    expect(calls).toHaveLength(1);
  });

  it('lists models, matches an implicit :latest tag, and runs a tiny chat', async () => {
    const { calls, fetchImpl } = mockFetch([
      { body: { models: [{ name: 'llama3.2:latest' }] } },
      { body: { message: { role: 'assistant', content: 'OK' } } },
    ]);

    const result = await testLlmConnection(ollamaConfig(), { fetchImpl });

    expect(result).toEqual({
      models: ['llama3.2:latest'],
      modelTested: 'llama3.2',
      reply: 'OK',
    });
    expect(calls.map((call) => call.url)).toEqual([
      'http://192.168.1.20:11434/api/tags',
      'http://192.168.1.20:11434/api/chat',
    ]);
    const chatBody = JSON.parse(String(calls[1]?.init?.body));
    expect(chatBody.options.num_predict).toBe(128);
  });

  it('fails before chat when the model is not installed', async () => {
    const { calls, fetchImpl } = mockFetch([
      { body: { models: [{ name: 'qwen2.5:7b' }, { name: 'mistral:latest' }] } },
    ]);

    await expect(
      testLlmConnection(ollamaConfig(), { fetchImpl }),
    ).rejects.toThrow(/Model "llama3.2" is not in the server's model list/);
    expect(calls).toHaveLength(1);
  });

  it('reports a model chat failure separately from a list failure', async () => {
    const { fetchImpl } = mockFetch([
      { body: { models: [{ name: 'llama3.2:latest' }] } },
      { status: 404, body: { error: 'model failed to load' } },
    ]);

    await expect(
      testLlmConnection(ollamaConfig(), { fetchImpl }),
    ).rejects.toThrow(/Connected to the server, but the model test failed/);
  });

  it('extracts thinking/reasoning replies when content is empty on reasoning models', () => {
    expect(
      extractOllamaText({
        message: { role: 'assistant', content: '', thinking: 'Thinking... OK' },
      }),
    ).toBe('Thinking... OK');
    expect(
      extractOpenAiText({
        choices: [
          { message: { role: 'assistant', content: '', reasoning: 'OK' } },
        ],
      }),
    ).toBe('OK');
  });
});
