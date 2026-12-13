import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { settings } from '@/db/schema';
import {
  DEFAULT_CURRENCY,
  isCurrencyCode,
  type CurrencyCode,
} from '@/lib/constants';
import { CURRENCY_SETTING_KEY } from '@/features/settings/repository';

/**
 * Reactive app-wide currency. Reads the `settings` table through a live query,
 * so every mounted screen updates the moment the preference changes.
 */
export function useCurrency(): CurrencyCode {
  const { data } = useLiveQuery(
    db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, CURRENCY_SETTING_KEY))
      .limit(1),
  );

  const value = data?.[0]?.value;
  return isCurrencyCode(value) ? value : DEFAULT_CURRENCY;
}
