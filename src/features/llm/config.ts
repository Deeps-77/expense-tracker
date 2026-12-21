import { getSetting, setSetting } from '@/features/settings/repository';

import {
  LLM_CONFIG_SETTING_KEY,
  normalizeLlmConfig,
  parseLlmConfig,
  serializeLlmConfig,
  type LlmConfig,
} from './configSchema';

/** Reads the saved local LLM config. Always resolves to a safe config object. */
export async function loadLlmConfig(): Promise<LlmConfig> {
  return parseLlmConfig(await getSetting(LLM_CONFIG_SETTING_KEY));
}

export async function saveLlmConfig(config: LlmConfig): Promise<void> {
  await setSetting(
    LLM_CONFIG_SETTING_KEY,
    serializeLlmConfig(normalizeLlmConfig(config)),
  );
}

/** Removes the saved URL, credentials, and model choice. */
export async function clearLlmConfig(): Promise<void> {
  await setSetting(LLM_CONFIG_SETTING_KEY, '');
}
