import { setSetting } from '@/features/settings/repository';

import { toReminderTimeKey } from './reminder';

export const REMINDER_ENABLED_KEY = 'daily_reminder_enabled';
export const REMINDER_TIME_KEY = 'daily_reminder_time';

/**
 * Persists the reminder preference. The notification itself is scheduled by
 * the reminders module; this only stores what the UI should show next launch.
 */
export async function saveReminderSettings(
  enabled: boolean,
  hour: number,
  minute: number,
): Promise<void> {
  await setSetting(REMINDER_ENABLED_KEY, enabled ? '1' : '0');
  await setSetting(REMINDER_TIME_KEY, toReminderTimeKey(hour, minute));
}
