import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text } from 'react-native';

import { colors, spacing, typography } from '@/ui/theme';

import { PinPad } from './PinPad';
import { showForgotPinAlert } from './pinMessages';
import {
  attemptPin,
  loadPinAttempts,
} from './pinRepository';
import {
  appendPinDigit,
  formatPinCooldown,
  removePinDigit,
  type PinLength,
} from './pinRules';

interface PinVerifyProps {
  length: PinLength;
  onVerified: () => void;
  helperText?: string | null;
  showForgotPin?: boolean;
}

/**
 * PIN entry with automatic submission and persisted cooldown feedback. Shared
 * by the launch gate and the "current PIN" checks in Settings.
 */
export function PinVerify({
  length,
  onVerified,
  helperText,
  showForgotPin = false,
}: PinVerifyProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [attemptsLoaded, setAttemptsLoaded] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const busyRef = useRef(false);
  const verifySeqRef = useRef(0);

  useEffect(() => {
    let active = true;

    const refreshAttempts = () => {
      loadPinAttempts()
        .then((attempts) => {
          if (active) {
            setCooldownUntil(attempts.lockedUntil);
            setNow(Date.now());
          }
        })
        .catch(() => {
          // attemptPin still enforces the persisted cooldown; failing to
          // pre-load it only means the countdown appears after the next try.
        })
        .finally(() => {
          if (active) {
            setAttemptsLoaded(true);
          }
        });
    };

    refreshAttempts();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        // A check that was in flight must not unlock or advance the flow when
        // the app returns; the user has to enter the PIN again.
        verifySeqRef.current += 1;
        busyRef.current = false;
        setVerifying(false);
        setValue('');
        setError(null);
      } else if (nextState === 'active') {
        refreshAttempts();
      }
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const cooldownRemaining = Math.max(0, cooldownUntil - now);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    if (cooldownUntil > Date.now()) {
      timer = setInterval(() => {
        const current = Date.now();
        setNow(current);
        if (current >= cooldownUntil && timer !== null) {
          clearInterval(timer);
          timer = null;
        }
      }, 500);
    }
    return () => {
      if (timer !== null) {
        clearInterval(timer);
      }
    };
  }, [cooldownUntil]);

  const verify = async (candidate: string) => {
    const seq = verifySeqRef.current + 1;
    verifySeqRef.current = seq;
    busyRef.current = true;
    setVerifying(true);
    setError(null);

    try {
      const result = await attemptPin(candidate, Date.now());
      if (seq !== verifySeqRef.current) {
        return;
      }
      if (result.ok) {
        setValue('');
        setVerifying(false);
        busyRef.current = false;
        verifySeqRef.current += 1;
        onVerified();
        return;
      }

      setValue('');
      if (result.reason === 'cooldown') {
        setCooldownUntil(Date.now() + result.retryAfterMs);
        setNow(Date.now());
      } else if (result.reason === 'not-configured') {
        setError('App lock is not set up on this device.');
      } else {
        setError('Incorrect PIN. Try again.');
      }
    } catch (reason: unknown) {
      if (seq !== verifySeqRef.current) {
        return;
      }
      setValue('');
      setError(
        reason instanceof Error ? reason.message : 'Could not verify PIN.',
      );
    } finally {
      if (seq === verifySeqRef.current) {
        busyRef.current = false;
        setVerifying(false);
      }
    }
  };

  const handleDigit = (digit: string) => {
    if (busyRef.current || !attemptsLoaded || cooldownRemaining > 0) {
      return;
    }
    const next = appendPinDigit(value, digit, length);
    if (next === value) {
      return;
    }
    setError(null);
    setValue(next);
    if (next.length === length) {
      void verify(next);
    }
  };

  const handleBackspace = () => {
    if (busyRef.current || !attemptsLoaded || cooldownRemaining > 0) {
      return;
    }
    setValue((current) => removePinDigit(current));
  };

  let message: string | null = null;
  let tone: 'muted' | 'error' = 'muted';
  if (cooldownRemaining > 0) {
    message = `Too many attempts. Try again in ${formatPinCooldown(
      cooldownRemaining,
    )}.`;
    tone = 'error';
  } else if (!attemptsLoaded) {
    message = 'Loading app lock…';
  } else if (verifying) {
    message = 'Checking…';
  } else if (error) {
    message = error;
    tone = 'error';
  }

  return (
    <>
      <PinPad
        length={length}
        value={value}
        onDigit={handleDigit}
        onBackspace={handleBackspace}
        disabled={!attemptsLoaded || verifying || cooldownRemaining > 0}
        message={message}
        messageTone={tone}
        helperText={helperText}
      />
      {showForgotPin ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Forgot PIN"
          onPress={showForgotPinAlert}
          style={({ pressed }) => [
            styles.forgotButton,
            pressed && styles.forgotButtonPressed,
          ]}>
          <Text style={styles.forgotLabel}>Forgot PIN?</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  forgotButton: {
    marginTop: spacing.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  forgotButtonPressed: {
    opacity: 0.6,
  },
  forgotLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.primary,
  },
});
