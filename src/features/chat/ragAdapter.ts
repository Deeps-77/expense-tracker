import { loadLlmConfig, runLlmChat } from '@/features/llm';

import { resolveChatBackend, type ChatBackend } from './backend';
import { callWorkersAi } from './cloudflare';
import { loadChatConfig } from './config';
import { buildChatMessages } from './prompt';
import { buildSpendingContext } from './snapshot';
import { loadSpendingSnapshot } from './spendingData';

export { resolveChatBackend, type ChatBackend } from './backend';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  /** True for local notices (errors, missing setup) rather than model replies. */
  isError?: boolean;
}

export interface ChatResponse {
  text: string;
}

/**
 * Plug-in interface for an AI backend. The default implementation uses a
 * local LLM when configured and Cloudflare Workers AI as the fallback.
 */
export interface ChatRagProvider {
  sendMessage(
    prompt: string,
    history: readonly ChatMessage[],
  ): Promise<ChatResponse>;
}

/** Raised when neither a local LLM nor Cloudflare is configured. */
export class ChatNotConfiguredError extends Error {
  constructor() {
    super(
      'AI assistant is not set up yet. Open Local LLM settings to connect Ollama, or AI settings to use Cloudflare Workers AI.',
    );
    this.name = 'ChatNotConfiguredError';
  }
}

/** Returns the backend Chat will use, or null when nothing is configured. */
export async function getChatBackend(): Promise<ChatBackend | null> {
  const [config, llmConfig] = await Promise.all([
    loadChatConfig(),
    loadLlmConfig(),
  ]);
  return resolveChatBackend(config, llmConfig);
}

export const chatRagProvider: ChatRagProvider = {
  async sendMessage(prompt, history) {
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      throw new Error('Type a question first.');
    }

    const [config, llmConfig] = await Promise.all([
      loadChatConfig(),
      loadLlmConfig(),
    ]);
    const backend = resolveChatBackend(config, llmConfig);
    if (!backend) {
      throw new ChatNotConfiguredError();
    }

    const snapshot = await loadSpendingSnapshot({
      months: config.contextMonths,
      recentTransactionsLimit: config.recentTransactionsLimit,
      includeNotes: config.includeNotes,
    });
    const context = buildSpendingContext(snapshot);
    const messages = buildChatMessages({
      prompt: trimmedPrompt,
      history,
      historyLimit: config.historyLimit,
      context,
    });

    const text =
      backend === 'local'
        ? await runLlmChat(llmConfig, {
            messages,
            temperature: config.temperature,
            maxTokens: config.maxTokens,
          })
        : await callWorkersAi({
            accountId: config.accountId,
            apiToken: config.apiToken,
            model: config.model,
            temperature: config.temperature,
            maxTokens: config.maxTokens,
            messages,
          });

    return { text };
  },
};
