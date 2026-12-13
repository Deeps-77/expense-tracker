import {
  DEFAULT_REMINDER_HOUR,
  DEFAULT_REMINDER_MINUTE,
  formatReminderTime,
  parseReminderTime,
  toReminderTimeKey,
} from '../reminder';

describe('parseReminderTime', () => {
  it('parses stored 24-hour times', () => {
    expect(parseReminderTime('08:05')).toEqual({ hour: 8, minute: 5 });
    expect(parseReminderTime('20:30')).toEqual({ hour: 20, minute: 30 });
    expect(parseReminderTime('0:00')).toEqual({ hour: 0, minute: 0 });
    expect(parseReminderTime('23:59')).toEqual({ hour: 23, minute: 59 });
  });

  it('falls back to the default for missing or invalid values', () => {
    const fallback = {
      hour: DEFAULT_REMINDER_HOUR,
      minute: DEFAULT_REMINDER_MINUTE,
    };

    expect(parseReminderTime(null)).toEqual(fallback);
    expect(parseReminderTime(undefined)).toEqual(fallback);
    expect(parseReminderTime('')).toEqual(fallback);
    expect(parseReminderTime('24:00')).toEqual(fallback);
    expect(parseReminderTime('12:60')).toEqual(fallback);
    expect(parseReminderTime('8pm')).toEqual(fallback);
  });
});

describe('toReminderTimeKey', () => {
  it('pads and clamps to a valid time', () => {
    expect(toReminderTimeKey(8, 5)).toBe('08:05');
    expect(toReminderTimeKey(0, 0)).toBe('00:00');
    expect(toReminderTimeKey(23, 59)).toBe('23:59');
    expect(toReminderTimeKey(30, 90)).toBe('23:59');
    expect(toReminderTimeKey(-1, -5)).toBe('00:00');
  });

  it('round-trips through parseReminderTime', () => {
    expect(parseReminderTime(toReminderTimeKey(19, 45))).toEqual({
      hour: 19,
      minute: 45,
    });
  });
});

describe('formatReminderTime', () => {
  it('formats a localized clock time', () => {
    expect(formatReminderTime(20, 0, 'en-US')).toBe('8:00 PM');
    expect(formatReminderTime(8, 5, 'en-US')).toBe('8:05 AM');
  });
});
