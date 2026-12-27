import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { settings } from '@/db/schema';
import {
  DEFAULT_CURRENCY,
  isCurrencyCode,
  type CurrencyCode,
} from '@/lib/constants';

export const CURRENCY_SETTING_KEY = 'currency';

export async function getSetting(key: string): Promise<string | null> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);

  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function deleteSetting(key: string): Promise<void> {
  await db.delete(settings).where(eq(settings.key, key));
}

export async function getCurrencySetting(): Promise<CurrencyCode> {
  const value = await getSetting(CURRENCY_SETTING_KEY);
  return isCurrencyCode(value) ? value : DEFAULT_CURRENCY;
}

export async function setCurrencySetting(
  currency: CurrencyCode,
): Promise<void> {
  await setSetting(CURRENCY_SETTING_KEY, currency);
}
