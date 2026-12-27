import * as SecureStore from 'expo-secure-store';

import {
  applyFailedPinAttempt,
  EMPTY_PIN_ATTEMPT_STATE,
  isPinLength,
  isValidPin,
  pinCooldownRemaining,
  type PinAttemptState,
  type PinLength,
} from './pinRules';
import {
  createPinRecord,
  verifyPinRecord,
  type PinRecord,
} from './pinSecurity';

const PIN_CONFIG_KEY = 'expenseTracker.appLock.config';
const PIN_ATTEMPTS_KEY = 'expenseTracker.appLock.attempts';
const PIN_ONBOARDING_KEY = 'expenseTracker.appLock.onboardingSeen';

export type PinVerificationResult =
  | { ok: true }
  | { ok: false; reason: 'not-configured' }
  | { ok: false; reason: 'incorrect' }
  | { ok: false; reason: 'cooldown'; retryAfterMs: number };

function isPinRecord(value: unknown): value is PinRecord {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const record = value as Partial<PinRecord>;
  return (
    record.version === 1 &&
    isPinLength(record.length) &&
    typeof record.salt === 'string' &&
    record.salt.length > 0 &&
    typeof record.hash === 'string' &&
    record.hash.length > 0
  );
}

function isAttemptState(value: unknown): value is PinAttemptState {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const state = value as Partial<PinAttemptState>;
  return (
    typeof state.failedAttempts === 'number' &&
    Number.isInteger(state.failedAttempts) &&
    state.failedAttempts >= 0 &&
    typeof state.lockedUntil === 'number' &&
    Number.isFinite(state.lockedUntil) &&
    state.lockedUntil >= 0
  );
}

async function readJson(key: string): Promise<unknown> {
  const raw = await SecureStore.getItemAsync(key);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export async function loadPinRecord(): Promise<PinRecord | null> {
  const value = await readJson(PIN_CONFIG_KEY);
  return isPinRecord(value) ? value : null;
}

export async function loadPinAttempts(): Promise<PinAttemptState> {
  const value = await readJson(PIN_ATTEMPTS_KEY);
  return isAttemptState(value) ? value : EMPTY_PIN_ATTEMPT_STATE;
}

export async function wasPinOnboardingSeen(): Promise<boolean> {
  return (await SecureStore.getItemAsync(PIN_ONBOARDING_KEY)) === '1';
}

export async function markPinOnboardingSeen(): Promise<void> {
  await SecureStore.setItemAsync(PIN_ONBOARDING_KEY, '1');
}

export async function savePin(
  pin: string,
  length: PinLength,
): Promise<PinRecord> {
  if (!isValidPin(pin, length)) {
    throw new Error(`PIN must contain exactly ${length} digits.`);
  }
  const record = await createPinRecord(pin, length);
  await SecureStore.setItemAsync(PIN_CONFIG_KEY, JSON.stringify(record));
  await resetPinAttempts();
  return record;
}

export async function clearPin(): Promise<void> {
  await SecureStore.deleteItemAsync(PIN_CONFIG_KEY);
  await resetPinAttempts();
}

export async function resetPinAttempts(): Promise<void> {
  await SecureStore.deleteItemAsync(PIN_ATTEMPTS_KEY);
}

async function savePinAttempts(state: PinAttemptState): Promise<void> {
  if (state.failedAttempts === 0 && state.lockedUntil === 0) {
    await resetPinAttempts();
    return;
  }
  await SecureStore.setItemAsync(PIN_ATTEMPTS_KEY, JSON.stringify(state));
}

let attemptQueue: Promise<void> = Promise.resolve();

async function attemptPinNow(
  pin: string,
  now: number,
): Promise<PinVerificationResult> {
  const record = await loadPinRecord();
  if (!record) {
    return { ok: false, reason: 'not-configured' };
  }

  const attempts = await loadPinAttempts();
  const remaining = pinCooldownRemaining(attempts, now);
  if (remaining > 0) {
    return { ok: false, reason: 'cooldown', retryAfterMs: remaining };
  }

  const matched =
    pin.length === record.length &&
    isValidPin(pin, record.length) &&
    (await verifyPinRecord(pin, record));

  if (matched) {
    if (attempts.failedAttempts > 0 || attempts.lockedUntil > 0) {
      await resetPinAttempts();
    }
    return { ok: true };
  }

  const next = applyFailedPinAttempt(attempts, now);
  await savePinAttempts(next);
  if (next.lockedUntil > now) {
    return {
      ok: false,
      reason: 'cooldown',
      retryAfterMs: next.lockedUntil - now,
    };
  }
  return { ok: false, reason: 'incorrect' };
}

/**
 * Verify a PIN with persisted throttling. Used by both the unlock screen and
 * the current-PIN checks in Settings, so Settings is not a way around the
 * cooldown. Attempts are serialized so an overlapping verification (for
 * example one invalidated by backgrounding) cannot race the next attempt.
 */
export function attemptPin(
  pin: string,
  now = Date.now(),
): Promise<PinVerificationResult> {
  const run = attemptQueue.then(() => attemptPinNow(pin, now));
  attemptQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
