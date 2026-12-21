import {
  callWorkersAi,
  ChatRequestError,
  extractWorkersAiError,
  extractWorkersAiText,
  workersAiUrl,
  type WorkersAiCallOptions,
} from '../cloudflare';

function fakeResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () =>
      typeof body === 'string' ? body : JSON.stringify(body),
  } as unknown as Response;
}

function baseOptions(
  fetchImpl: typeof fetch,
  overrides: Partial<WorkersAiCallOptions> = {},
): WorkersAiCallOptions {
  return {
    accountId: 'acc-123',
    apiToken: 'secret-token',
    model: '@cf/meta/llama-3.1-8b-instruct',
    temperature: 0.2,
    maxTokens: 512,
    messages: [
      { role: 'system', content: 'rules' },
      { role: 'user', content: 'Where did my money go?' },
    ],
    fetchImpl,
    ...overrides,
  };
}

describe('workersAiUrl', () => {
  it('keeps model slashes and @ readable in the path', () => {
    expect(workersAiUrl('acc-123', '@cf/meta/llama-3.1-8b-instruct')).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc-123/ai/run/@cf/meta/llama-3.1-8b-instruct',
    );
  });

  it('trims leading slashes and encodes the account id', () => {
    expect(workersAiUrl(' acc/1 ', '/@hf/model')).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc%2F1/ai/run/@hf/model',
    );
  });
});

describe('Workers AI response parsing', () => {
  it('extracts text from the standard response envelope', () => {
    expect(
      extractWorkersAiText({ result: { response: '  You spent 500  ' } }),
    ).toBe('You spent 500');
    expect(extractWorkersAiText({ result: 'plain' })).toBe('plain');
    expect(
      extractWorkersAiText({
        result: { choices: [{ message: { content: 'choice reply' } }] },
      }),
    ).toBe('choice reply');
    expect(extractWorkersAiText({ result: { response: '   ' } })).toBeNull();
    expect(extractWorkersAiText(null)).toBeNull();
  });

  it('extracts the first error message', () => {
    expect(
      extractWorkersAiError({
        errors: [{ code: 1, message: 'Invalid model' }],
      }),
    ).toBe('Invalid model');
    expect(extractWorkersAiError({ errors: ['plain error'] })).toBe(
      'plain error',
    );
    expect(extractWorkersAiError({ errors: [] })).toBeNull();
    expect(extractWorkersAiError(undefined)).toBeNull();
  });
});

describe('callWorkersAi', () => {
  it('posts the messages and generation options with bearer auth', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return fakeResponse(200, {
        success: true,
        result: { response: 'You spent ₹500 on food.' },
        errors: [],
      });
    }) as unknown as typeof fetch;

    const text = await callWorkersAi(baseOptions(fetchImpl));

    expect(text).toBe('You spent ₹500 on food.');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(
      'https://api.cloudflare.com/client/v4/accounts/acc-123/ai/run/@cf/meta/llama-3.1-8b-instruct',
    );
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer secret-token');
    expect(headers['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.messages).toHaveLength(2);
    expect(body.temperature).toBe(0.2);
    expect(body.max_tokens).toBe(512);
    expect(body.stream).toBe(false);
  });

  it('surfaces Cloudflare errors returned with a 200 status', async () => {
    const fetchImpl = (async () =>
      fakeResponse(200, {
        success: false,
        errors: [{ message: 'Model unavailable' }],
      })) as unknown as typeof fetch;

    await expect(callWorkersAi(baseOptions(fetchImpl))).rejects.toThrow(
      new ChatRequestError('Model unavailable'),
    );
  });

  it('maps HTTP auth, model, rate-limit, and server failures to clear messages', async () => {
    const cases: [number, RegExp][] = [
      [401, /API token/],
      [403, /permission/],
      [404, /model or account/],
      [429, /rate limit/],
      [500, /temporarily unavailable/],
    ];

    for (const [status, pattern] of cases) {
      const fetchImpl = (async () =>
        fakeResponse(status, { success: false, errors: [] })) as unknown as typeof fetch;
      await expect(callWorkersAi(baseOptions(fetchImpl))).rejects.toThrow(
        pattern,
      );
    }
  });

  it('explains network failures and aborts', async () => {
    const offline = (async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;
    await expect(callWorkersAi(baseOptions(offline))).rejects.toThrow(
      /Could not reach Cloudflare/,
    );

    const aborted = (async () => {
      const error = new Error('Aborted');
      error.name = 'AbortError';
      throw error;
    }) as unknown as typeof fetch;
    await expect(callWorkersAi(baseOptions(aborted))).rejects.toThrow(
      /timed out/,
    );
  });

  it('aborts requests that exceed the timeout', async () => {
    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('Aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as unknown as typeof fetch;

    await expect(
      callWorkersAi(baseOptions(hanging, { timeoutMs: 5 })),
    ).rejects.toThrow(/timed out/);
  });

  it('rejects empty or non-JSON responses', async () => {
    const nonJson = (async () =>
      fakeResponse(200, '<html>oops</html>')) as unknown as typeof fetch;
    await expect(callWorkersAi(baseOptions(nonJson))).rejects.toThrow(
      /empty or unexpected response/,
    );
  });
});
