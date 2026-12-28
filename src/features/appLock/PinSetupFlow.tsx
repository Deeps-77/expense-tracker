import Ionicons from '@/ui/Ionicons';
import { useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, radius, spacing, typography } from '@/ui/theme';

import { PinPad } from './PinPad';
import { PIN_RECOVERY_SUMMARY } from './pinMessages';
import {
  appendPinDigit,
  removePinDigit,
  type PinLength,
} from './pinRules';

type SetupStep = 'choose' | 'enter' | 'confirm';

interface PinSetupFlowProps {
  heading: string;
  /** Label for leaving setup from the length chooser (Skip in onboarding, Cancel in Settings). */
  exitLabel: string;
  onExit: () => void | Promise<void>;
  onComplete: (pin: string, length: PinLength) => Promise<void>;
}

export function PinSetupFlow({
  heading,
  exitLabel,
  onExit,
  onComplete,
}: PinSetupFlowProps) {
  const [step, setStep] = useState<SetupStep>('choose');
  const [length, setLength] = useState<PinLength>(4);
  const [firstPin, setFirstPin] = useState('');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exiting, setExiting] = useState(false);
  const busyRef = useRef(false);

  const chooseLength = (nextLength: PinLength) => {
    setLength(nextLength);
    setFirstPin('');
    setValue('');
    setError(null);
    setStep('enter');
  };

  const backToChoose = () => {
    if (busyRef.current) {
      return;
    }
    setFirstPin('');
    setValue('');
    setError(null);
    setStep('choose');
  };

  const startOver = () => {
    if (busyRef.current) {
      return;
    }
    setFirstPin('');
    setValue('');
    setError(null);
    setStep('enter');
  };

  const save = async (pin: string) => {
    busyRef.current = true;
    setSaving(true);
    try {
      await onComplete(pin, length);
    } catch (reason: unknown) {
      busyRef.current = false;
      setSaving(false);
      setValue('');
      setError(
        reason instanceof Error ? reason.message : 'Could not save PIN.',
      );
    }
  };

  const handleDigit = (digit: string) => {
    if (busyRef.current || saving) {
      return;
    }
    const next = appendPinDigit(value, digit, length);
    if (next === value) {
      return;
    }
    setError(null);
    setValue(next);
    if (next.length !== length) {
      return;
    }

    if (step === 'enter') {
      setFirstPin(next);
      setValue('');
      setStep('confirm');
      return;
    }

    if (next !== firstPin) {
      setFirstPin('');
      setValue('');
      setStep('enter');
      setError('PINs did not match. Enter your PIN again.');
      return;
    }

    void save(next);
  };

  const handleExit = async () => {
    if (busyRef.current || exiting) {
      return;
    }
    setExiting(true);
    setError(null);
    try {
      await onExit();
    } catch (reason: unknown) {
      setExiting(false);
      setError(
        reason instanceof Error ? reason.message : 'Please try again.',
      );
    }
  };

  if (step === 'choose') {
    return (
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <View style={styles.heroIcon}>
          <Ionicons
            name="lock-closed-outline"
            size={30}
            color={colors.primary}
          />
        </View>
        <Text style={styles.title}>{heading}</Text>
        <Text style={styles.subtitle}>
          Choose a PIN length. You will enter it twice to confirm. You can
          change or turn it off later in Settings.
        </Text>

        <View style={styles.card}>
          <View style={[styles.infoRow, styles.divider]}>
            <View style={styles.infoIcon}>
              <Ionicons
                name="keypad-outline"
                size={18}
                color={colors.primary}
              />
            </View>
            <View style={styles.infoText}>
              <Text style={styles.infoTitle}>Locks on launch and resume</Text>
              <Text style={styles.infoBody}>
                The app asks for your PIN every time it opens and whenever it
                returns from the background.
              </Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <View style={styles.infoIcon}>
              <Ionicons
                name="shield-checkmark-outline"
                size={18}
                color={colors.primary}
              />
            </View>
            <View style={styles.infoText}>
              <Text style={styles.infoTitle}>
                A privacy gate, not encryption
              </Text>
              <Text style={styles.infoBody}>
                The PIN does not encrypt local files or Google Drive backups.
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.warningBox}>
          <Ionicons
            name="information-circle-outline"
            size={18}
            color={colors.warning}
            style={styles.warningIcon}
          />
          <Text style={styles.warningText}>{PIN_RECOVERY_SUMMARY}</Text>
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Set up 4-digit PIN"
          disabled={exiting}
          onPress={() => chooseLength(4)}
          style={({ pressed }) => [
            styles.primaryButton,
            pressed && styles.primaryButtonPressed,
            exiting && styles.buttonDisabled,
          ]}>
          <Text style={styles.primaryLabel}>Set up 4-digit PIN</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Set up 6-digit PIN"
          disabled={exiting}
          onPress={() => chooseLength(6)}
          style={({ pressed }) => [
            styles.secondaryButton,
            pressed && styles.secondaryButtonPressed,
            exiting && styles.buttonDisabled,
          ]}>
          <Text style={styles.secondaryLabel}>Set up 6-digit PIN</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={exitLabel}
          disabled={exiting}
          onPress={() => {
            void handleExit();
          }}
          style={({ pressed }) => [
            styles.exitButton,
            pressed && styles.exitButtonPressed,
          ]}>
          <Text style={styles.exitLabel}>
            {exiting ? 'Please wait…' : exitLabel}
          </Text>
        </Pressable>
      </ScrollView>
    );
  }

  const entering = step === 'enter';

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={styles.setupContent}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}>
      <Text style={styles.eyebrow}>
        {entering ? 'Step 1 of 2' : 'Step 2 of 2'}
      </Text>
      <Text style={styles.setupTitle}>
        {entering
          ? `Create a ${length}-digit PIN`
          : `Confirm your ${length}-digit PIN`}
      </Text>
      <Text style={styles.setupSubtitle}>
        {entering
          ? 'Enter the PIN you want to use.'
          : 'Enter the same PIN again.'}
      </Text>

      <PinPad
        length={length}
        value={value}
        onDigit={handleDigit}
        onBackspace={() => setValue((current) => removePinDigit(current))}
        disabled={saving}
        message={
          saving ? 'Saving…' : error ?? (entering ? null : 'Re-enter to confirm')
        }
        messageTone={error ? 'error' : 'muted'}
      />

      <View style={styles.footerActions}>
        {entering ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose a different PIN length"
            disabled={saving}
            onPress={backToChoose}
            style={({ pressed }) => [
              styles.textButton,
              pressed && styles.textButtonPressed,
            ]}>
            <Text style={styles.textButtonLabel}>
              Choose a different length
            </Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Start over"
            disabled={saving}
            onPress={startOver}
            style={({ pressed }) => [
              styles.textButton,
              pressed && styles.textButtonPressed,
            ]}>
            <Text style={styles.textButtonLabel}>Start over</Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.xl,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xxl,
  },
  setupContent: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  heroIcon: {
    width: 64,
    height: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  subtitle: {
    marginTop: spacing.sm,
    fontSize: typography.body,
    color: colors.textMuted,
    lineHeight: 22,
    textAlign: 'center',
  },
  card: {
    marginTop: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  divider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  infoIcon: {
    width: 38,
    height: 38,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoText: {
    flex: 1,
    gap: 2,
  },
  infoTitle: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.text,
  },
  infoBody: {
    fontSize: typography.caption,
    lineHeight: 19,
    color: colors.textMuted,
  },
  warningBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: '#FFFBEB',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#FDE68A',
  },
  warningIcon: {
    marginTop: 1,
  },
  warningText: {
    flex: 1,
    fontSize: typography.caption,
    lineHeight: 19,
    color: '#92400E',
  },
  errorText: {
    marginTop: spacing.md,
    fontSize: typography.caption,
    color: colors.danger,
    textAlign: 'center',
  },
  primaryButton: {
    marginTop: spacing.xl,
    alignSelf: 'stretch',
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
  },
  primaryButtonPressed: {
    backgroundColor: '#4338CA',
  },
  primaryLabel: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  secondaryButton: {
    marginTop: spacing.md,
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.primary,
  },
  secondaryButtonPressed: {
    backgroundColor: colors.primarySoft,
  },
  secondaryLabel: {
    color: colors.primary,
    fontSize: typography.body,
    fontWeight: '700',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  exitButton: {
    marginTop: spacing.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
  },
  exitButtonPressed: {
    opacity: 0.6,
  },
  exitLabel: {
    color: colors.textMuted,
    fontSize: typography.body,
    fontWeight: '600',
  },
  eyebrow: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  setupTitle: {
    marginTop: spacing.sm,
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
    textAlign: 'center',
  },
  setupSubtitle: {
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
  },
  footerActions: {
    marginTop: spacing.lg,
    alignItems: 'center',
  },
  textButton: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  textButtonPressed: {
    opacity: 0.6,
  },
  textButtonLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: colors.primary,
  },
});
