import { callWorkersAi } from './cloudflare';
import { isChatConfigured, loadChatConfig } from './config';
import { buildChatMessages } from './prompt';
import { buildSpendingContext } from './snapshot';
import { loadSpendingSnapshot } from './spendingData';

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
 * Plug-in interface for an AI backend. The default implementation uses
 * Cloudflare Workers AI with a locally built spending snapshot.
 */
export interface ChatRagProvider {
  sendMessage(
    prompt: string,
    history: readonly ChatMessage[],
  ): Promise<ChatResponse>;
}

/** Raised when the Cloudflare config is missing or invalid. */
export class ChatNotConfiguredError extends Error {
  constructor() {
    super(
      'AI assistant is not set up yet. Open AI settings to add your Cloudflare Workers AI details.',
    );
    this.name = 'ChatNotConfiguredError';
  }
}

export const chatRagProvider: ChatRagProvider = {
  async sendMessage(prompt, history) {
    const trimmedPrompt = prompt.trim();
    if (!trimmedPrompt) {
      throw new Error('Type a question first.');
    }

    const config = await loadChatConfig();
    if (!isChatConfigured(config)) {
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

    const text = await callWorkersAi({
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
