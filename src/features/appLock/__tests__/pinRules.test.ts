import {
  appendPinDigit,
  applyFailedPinAttempt,
  EMPTY_PIN_ATTEMPT_STATE,
  formatPinCooldown,
  INITIAL_COOLDOWN_MS,
  isPinLength,
  isValidPin,
  MAX_COOLDOWN_MS,
  pinCooldownMs,
  pinCooldownRemaining,
  removePinDigit,
} from '../pinRules';

describe('PIN validation', () => {
  it('accepts only 4- or 6-digit PIN lengths', () => {
    expect(isPinLength(4)).toBe(true);
    expect(isPinLength(6)).toBe(true);
    expect(isPinLength(5)).toBe(false);
    expect(isPinLength(3)).toBe(false);
    expect(isPinLength('4')).toBe(false);
    expect(isPinLength(null)).toBe(false);
  });

  it('requires the exact length and digits only', () => {
    expect(isValidPin('1234', 4)).toBe(true);
    expect(isValidPin('0000', 4)).toBe(true);
    expect(isValidPin('123456', 6)).toBe(true);
    expect(isValidPin('1234', 6)).toBe(false);
    expect(isValidPin('12345', 4)).toBe(false);
    expect(isValidPin('123', 4)).toBe(false);
    expect(isValidPin('12a4', 4)).toBe(false);
    expect(isValidPin(' 1234', 4)).toBe(false);
    expect(isValidPin('١٢٣٤', 4)).toBe(false);
  });
});

describe('PIN keypad editing', () => {
  it('appends one digit until the PIN is full', () => {
    expect(appendPinDigit('', '1', 4)).toBe('1');
    expect(appendPinDigit('123', '4', 4)).toBe('1234');
    expect(appendPinDigit('1234', '5', 4)).toBe('1234');
    expect(appendPinDigit('', '0', 6)).toBe('0');
  });

  it('ignores non-digits and multi-character input', () => {
    expect(appendPinDigit('12', 'a', 4)).toBe('12');
    expect(appendPinDigit('12', '12', 4)).toBe('12');
    expect(appendPinDigit('12', ' ', 4)).toBe('12');
    expect(appendPinDigit('12', '', 4)).toBe('12');
  });

  it('removes one trailing digit and safely handles empty input', () => {
    expect(removePinDigit('1234')).toBe('123');
    expect(removePinDigit('1')).toBe('');
    expect(removePinDigit('')).toBe('');
  });
});

describe('PIN attempt throttling', () => {
  it('has no cooldown for the first four misses', () => {
    expect(pinCooldownMs(0)).toBe(0);
    expect(pinCooldownMs(1)).toBe(0);
    expect(pinCooldownMs(4)).toBe(0);
  });

  it('doubles from 30 seconds on the fifth miss and caps at five minutes', () => {
    expect(pinCooldownMs(5)).toBe(INITIAL_COOLDOWN_MS);
    expect(pinCooldownMs(6)).toBe(60_000);
    expect(pinCooldownMs(7)).toBe(120_000);
    expect(pinCooldownMs(8)).toBe(240_000);
    expect(pinCooldownMs(9)).toBe(MAX_COOLDOWN_MS);
    expect(pinCooldownMs(50)).toBe(MAX_COOLDOWN_MS);
  });

  it('records the cooldown deadline from the moment of failure', () => {
    let state = EMPTY_PIN_ATTEMPT_STATE;
    const now = 1_000_000;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      state = applyFailedPinAttempt(state, now);
      expect(state).toEqual({ failedAttempts: attempt, lockedUntil: 0 });
    }

    state = applyFailedPinAttempt(state, now);
    expect(state).toEqual({
      failedAttempts: 5,
      lockedUntil: now + 30_000,
    });
    expect(pinCooldownRemaining(state, now + 10_000)).toBe(20_000);
    expect(pinCooldownRemaining(state, now + 30_000)).toBe(0);
    expect(pinCooldownRemaining(state, now + 50_000)).toBe(0);
  });

  it('formats remaining cooldown as seconds or minutes', () => {
    expect(formatPinCooldown(0)).toBe('0s');
    expect(formatPinCooldown(-100)).toBe('0s');
    expect(formatPinCooldown(1)).toBe('1s');
    expect(formatPinCooldown(999)).toBe('1s');
    expect(formatPinCooldown(30_000)).toBe('30s');
    expect(formatPinCooldown(60_000)).toBe('1:00');
    expect(formatPinCooldown(65_000)).toBe('1:05');
    expect(formatPinCooldown(300_000)).toBe('5:00');
  });
});
