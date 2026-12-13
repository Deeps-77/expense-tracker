import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { inArray } from 'drizzle-orm';

import { db } from '@/db/client';
import { settings } from '@/db/schema';
import { parseReminderTime } from '@/features/reminders/reminder';
import {
  REMINDER_ENABLED_KEY,
  REMINDER_TIME_KEY,
} from '@/features/reminders/repository';

export interface ReminderSettings {
  enabled: boolean;
  hour: number;
  minute: number;
  /** False until the first database read resolves. */
  loaded: boolean;
  error: Error | undefined;
}

/**
 * Reactive reminder settings. Missing keys fall back to "off at 20:00", so
 * first launch shows a sensible default without needing a seed row.
 */
export function useReminderSettings(): ReminderSettings {
  const { data, error, updatedAt } = useLiveQuery(
    db
      .select({ key: settings.key, value: settings.value })
      .from(settings)
      .where(inArray(settings.key, [REMINDER_ENABLED_KEY, REMINDER_TIME_KEY])),
  );

  const values = new Map((data ?? []).map((row) => [row.key, row.value]));
  const { hour, minute } = parseReminderTime(
    values.get(REMINDER_TIME_KEY),
  );

  return {
    enabled: values.get(REMINDER_ENABLED_KEY) === '1',
    hour,
    minute,
    loaded: updatedAt !== undefined,
    error,
  };
}
