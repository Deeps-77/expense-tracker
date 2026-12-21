import {
  isLlmConfigured,
  type LlmConfig,
} from '@/features/llm/configSchema';

import { isChatConfigured, type ChatConfig } from './configSchema';

export type ChatBackend = 'local' | 'cloudflare';

/**
 * A local LLM takes priority when it is fully configured; Cloudflare Workers
 * AI remains the fallback for devices that only have the existing config.
 */
export function resolveChatBackend(
  chatConfig: ChatConfig,
  llmConfig: LlmConfig,
): ChatBackend | null {
  if (isLlmConfigured(llmConfig)) return 'local';
  if (isChatConfigured(chatConfig)) return 'cloudflare';
  return null;
}
