/**
 * Pure PIN rules shared by setup, unlock and Settings.
 *
 * A PIN is a local privacy gate, not database encryption. Verification
 * throttling lives on-device and is persisted so killing the app does not
 * reset a cooldown.
 */

export const PIN_LENGTHS = [4, 6] as const;
export type PinLength = (typeof PIN_LENGTHS)[number];

export function isPinLength(value: unknown): value is PinLength {
  return value === 4 || value === 6;
}

export function isValidPin(value: string, length: PinLength): boolean {
  if (value.length !== length) {
    return false;
  }
  for (const character of value) {
    if (character < '0' || character > '9') {
      return false;
    }
  }
  return true;
}

/** Add one keypad digit, ignoring input once the PIN is full. */
export function appendPinDigit(
  current: string,
  digit: string,
  length: PinLength,
): string {
  if (current.length >= length || digit.length !== 1) {
    return current;
  }
  if (digit < '0' || digit > '9') {
    return current;
  }
  return `${current}${digit}`;
}

export function removePinDigit(current: string): string {
  return current.slice(0, -1);
}

export const MAX_ATTEMPTS_BEFORE_COOLDOWN = 5;
export const INITIAL_COOLDOWN_MS = 30_000;
export const MAX_COOLDOWN_MS = 5 * 60_000;

export interface PinAttemptState {
  failedAttempts: number;
  lockedUntil: number;
}

export const EMPTY_PIN_ATTEMPT_STATE: PinAttemptState = {
  failedAttempts: 0,
  lockedUntil: 0,
};

/**
 * No delay for the first four misses. From the fifth miss onward the delay
 * doubles (30s, 60s, 120s, 240s) and is capped at five minutes.
 */
export function pinCooldownMs(failedAttempts: number): number {
  if (failedAttempts < MAX_ATTEMPTS_BEFORE_COOLDOWN) {
    return 0;
  }
  const exponent = failedAttempts - MAX_ATTEMPTS_BEFORE_COOLDOWN;
  return Math.min(MAX_COOLDOWN_MS, INITIAL_COOLDOWN_MS * 2 ** exponent);
}

export function applyFailedPinAttempt(
  previous: PinAttemptState,
  now: number,
): PinAttemptState {
  const failedAttempts = previous.failedAttempts + 1;
  const cooldown = pinCooldownMs(failedAttempts);
  return {
    failedAttempts,
    lockedUntil: cooldown > 0 ? now + cooldown : 0,
  };
}

export function pinCooldownRemaining(
  state: PinAttemptState,
  now: number,
): number {
  return Math.max(0, state.lockedUntil - now);
}

export function formatPinCooldown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) {
    return `${seconds}s`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
