import { DEFAULT_LLM_CONFIG, type LlmConfig } from '@/features/llm/configSchema';

import { resolveChatBackend } from '../backend';
import {
  DEFAULT_CHAT_CONFIG,
  type ChatConfig,
} from '../configSchema';

function cloudflareConfig(overrides: Partial<ChatConfig> = {}): ChatConfig {
  return {
    ...DEFAULT_CHAT_CONFIG,
    accountId: 'acc-123',
    apiToken: 'secret-token',
    model: '@cf/meta/llama-3.1-8b-instruct',
    ...overrides,
  };
}

function localLlmConfig(overrides: Partial<LlmConfig> = {}): LlmConfig {
  return {
    ...DEFAULT_LLM_CONFIG,
    baseUrl: 'http://192.168.1.20:11434',
    model: 'llama3.2',
    ...overrides,
  };
}

describe('resolveChatBackend', () => {
  it('returns null when neither local LLM nor Cloudflare is configured', () => {
    expect(
      resolveChatBackend(DEFAULT_CHAT_CONFIG, DEFAULT_LLM_CONFIG),
    ).toBeNull();
  });

  it('uses Cloudflare only as the fallback', () => {
    expect(
      resolveChatBackend(cloudflareConfig(), DEFAULT_LLM_CONFIG),
    ).toBe('cloudflare');
  });

  it('prefers a configured local LLM even when Cloudflare is also configured', () => {
    expect(
      resolveChatBackend(cloudflareConfig(), localLlmConfig()),
    ).toBe('local');
    expect(
      resolveChatBackend(DEFAULT_CHAT_CONFIG, localLlmConfig()),
    ).toBe('local');
  });

  it('ignores an incomplete local LLM config', () => {
    expect(
      resolveChatBackend(
        cloudflareConfig(),
        localLlmConfig({ baseUrl: '' }),
      ),
    ).toBe('cloudflare');
    expect(
      resolveChatBackend(
        DEFAULT_CHAT_CONFIG,
        localLlmConfig({ model: '' }),
      ),
    ).toBeNull();
  });
});
