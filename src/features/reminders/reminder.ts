/**
 * Pure helpers for the daily reminder setting. Times are wall-clock local
 * times ("HH:mm") because notifications fire in the device's timezone.
 */

export const DEFAULT_REMINDER_HOUR = 20;
export const DEFAULT_REMINDER_MINUTE = 0;

export interface ReminderTime {
  hour: number;
  minute: number;
}

export function parseReminderTime(
  value: string | null | undefined,
): ReminderTime {
  if (value) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (match) {
      const hour = Number(match[1]);
      const minute = Number(match[2]);

      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        return { hour, minute };
      }
    }
  }

  return { hour: DEFAULT_REMINDER_HOUR, minute: DEFAULT_REMINDER_MINUTE };
}

/** Clamps to a valid local time and pads to "HH:mm". */
export function toReminderTimeKey(hour: number, minute: number): string {
  const safeHour = Math.min(23, Math.max(0, Math.trunc(hour)));
  const safeMinute = Math.min(59, Math.max(0, Math.trunc(minute)));
  return `${String(safeHour).padStart(2, '0')}:${String(safeMinute).padStart(
    2,
    '0',
  )}`;
}

/** Localized display label, e.g. "8:00 PM". */
export function formatReminderTime(
  hour: number,
  minute: number,
  locale?: string,
): string {
  const date = new Date(2000, 0, 1, hour, minute);
  return date.toLocaleTimeString(locale, {
    hour: 'numeric',
    minute: '2-digit',
  });
}
