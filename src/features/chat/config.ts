import { getSetting, setSetting } from '@/features/settings/repository';

import {
  CHAT_CONFIG_SETTING_KEY,
  parseChatConfig,
  serializeChatConfig,
  type ChatConfig,
} from './configSchema';

export * from './configSchema';

/** Reads the saved chat config. Always resolves to a safe config object. */
export async function loadChatConfig(): Promise<ChatConfig> {
  return parseChatConfig(await getSetting(CHAT_CONFIG_SETTING_KEY));
}

export async function saveChatConfig(config: ChatConfig): Promise<void> {
  await setSetting(CHAT_CONFIG_SETTING_KEY, serializeChatConfig(config));
}

/** Removes saved credentials and tuning by clearing the stored blob. */
export async function clearChatConfig(): Promise<void> {
  await setSetting(CHAT_CONFIG_SETTING_KEY, '');
}
